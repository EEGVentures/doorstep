// Operations dashboard (ops and admin only; the server checks the role on every call).
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/lib/auth';
import { eventDate, eventTime, pounds2 } from '@/lib/format';
import { Loader, Notice } from '@/components/ui';

type Dash = {
  affiliateLinks: { link_id: string; code: string; partner_id: string; partner_name: string; event_title: string; visits: number; unique_visitors: number; signups: number; paid_orders: number; tickets_sold: number; net_revenue_pence: number; marketing_optins: number }[];
  orderExceptions: { id: string; ref: string; exception_reason: string; total_pence: number }[];
  closeoffsAwaitingAck: { id: string; version: number; kind: string; delivery_status: string; valid_total: number; event: { title: string; doors_at: string } }[];
  upcomingEvents: { id: string; title: string; doors_at: string; status: string; venue: { name: string; city: string } }[];
};

type PassCheck =
  | { found: false; reason: 'not_a_doorstep_code' | 'unknown_code' }
  | { found: true; ticket: { status: 'valid' | 'revoked'; revoked_reason: string | null; holder_first_name: string | null; holder_last_name: string | null;
      ticket_type: { name: string }; order: { ref: string }; event: { title: string; doors_at: string; venue: { name: string; city: string } } } };

/** Door tests: send the QR code ticket list for an event to the internal test inbox now, and check a pass code by hand. */
function DoorTests({ events }: { events: Dash['upcomingEvents'] }) {
  const [eventId, setEventId] = useState(events[0]?.id ?? '');
  const [sendMsg, setSendMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [check, setCheck] = useState<PassCheck | null>(null);

  async function sendList() {
    setBusy(true); setSendMsg(null);
    try {
      const r = await api<{ delivery_status: string; valid: number; recipients: string[]; delivery_error?: string }>('ops?action=door-test-closeoff', { body: { eventId } });
      if (r.delivery_status === 'held_test_mode') setSendMsg({ tone: 'success', text: `Sent ${r.valid} valid ticket${r.valid === 1 ? '' : 's'} to ${r.recipients.join(', ')}. The venue was not emailed.` });
      else if (r.delivery_status === 'skipped_no_recipient') setSendMsg({ tone: 'error', text: 'No test inbox is set (CLOSEOFF_TEST_RECIPIENT in Vercel).' });
      else setSendMsg({ tone: 'error', text: `Not sent: ${r.delivery_error ?? r.delivery_status}` });
    } catch (e) {
      setSendMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'Could not send. Try again.' });
    } finally { setBusy(false); }
  }
  async function checkPass(e: React.FormEvent) {
    e.preventDefault(); setCheck(null);
    setCheck(await api<PassCheck>('ops?action=check-pass', { body: { code } }));
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Door tests</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">Emails this event’s valid tickets as the standard close-off CSV, now, to the internal test inbox only. Hand the file to the box office to load into their scanner. The scheduled reports carry on as normal.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[16rem] flex-1">
            <label className="label" htmlFor="dt-event">Event</label>
            <select id="dt-event" className="field" value={eventId} onChange={(e) => setEventId(e.target.value)}>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title} · {ev.venue.name}, {ev.venue.city} · {eventDate(ev.doors_at)} doors {eventTime(ev.doors_at)}</option>)}
            </select>
          </div>
          <button className="btn-secondary" disabled={!eventId || busy} onClick={sendList}>{busy ? 'Sending…' : 'Email QR code ticket list to test inbox'}</button>
        </div>
        {sendMsg && <Notice tone={sendMsg.tone}>{sendMsg.text}</Notice>}
      </div>
      <form className="card space-y-3 p-4" onSubmit={checkPass}>
        <label className="label" htmlFor="dt-code">Check a door pass code</label>
        <div className="flex flex-wrap gap-3">
          <input id="dt-code" className="field flex-1 font-mono uppercase" autoComplete="off" autoCapitalize="characters" spellCheck={false}
            placeholder="12 characters, e.g. from a scanner" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn-secondary" disabled={!code.trim()}>Check</button>
        </div>
        {check && (!check.found
          ? <Notice tone="error">{check.reason === 'unknown_code' ? 'Not a Doorstep ticket. Refuse entry.' : 'That isn’t a Doorstep code (12 letters and numbers).'}</Notice>
          : check.ticket.status === 'valid'
            ? <Notice tone="success"><strong>Valid.</strong> {check.ticket.event.title}, {check.ticket.event.venue.name} · {eventDate(check.ticket.event.doors_at)} · {check.ticket.ticket_type.name} · {[check.ticket.holder_first_name, check.ticket.holder_last_name].filter(Boolean).join(' ') || 'No name'} · order {check.ticket.order.ref}</Notice>
            : <Notice tone="error"><strong>Revoked. Refuse entry.</strong> {check.ticket.revoked_reason ?? ''} ({check.ticket.event.title}, order {check.ticket.order.ref})</Notice>)}
      </form>
    </section>
  );
}

/** Admins: tickets per account (across orders) and per order for one event. 6 is the default; raise it for family block bookings. */
function TicketLimits({ events }: { events: Dash['upcomingEvents'] }) {
  const [eventId, setEventId] = useState(events[0]?.id ?? '');
  const [perAccount, setPerAccount] = useState(6);
  const [perOrder, setPerOrder] = useState(6);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  async function save() {
    setMsg(null);
    try {
      const r = await api<{ title: string; perAccount: number; perOrder: number }>('ops?action=set-ticket-limits', { body: { eventId, perAccount, perOrder } });
      setMsg({ tone: 'success', text: `${r.title}: up to ${r.perAccount} tickets per account, ${r.perOrder} per order.` });
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'That did not work. Try again.' });
    }
  }
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Ticket limits</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">Default is 6 per account per event, counted across all of an account’s orders. Raise it for family block bookings, such as ice shows. Admins only.</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div><label className="label" htmlFor="tl-event">Event</label>
            <select id="tl-event" className="field" value={eventId} onChange={(e) => setEventId(e.target.value)}>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title} · {ev.venue.name} · {eventDate(ev.doors_at)}</option>)}
            </select></div>
          <div><label className="label" htmlFor="tl-acc">Per account</label><input id="tl-acc" type="number" min={1} max={50} className="field w-28" value={perAccount} onChange={(e) => setPerAccount(Number(e.target.value))} /></div>
          <div><label className="label" htmlFor="tl-ord">Per order</label><input id="tl-ord" type="number" min={1} max={20} className="field w-28" value={perOrder} onChange={(e) => setPerOrder(Number(e.target.value))} /></div>
        </div>
        <button className="btn-secondary" disabled={!eventId || perAccount < 1 || perOrder < 1} onClick={save}>Save limits</button>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
    </section>
  );
}

/** Admins: suspend an account that resells tickets (terms, draft 8 Dec 2026), or reinstate it. Audited. */
function AccountSuspension() {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  async function run(action: 'suspend-account' | 'reinstate-account') {
    setMsg(null);
    try {
      await api(`ops?action=${action}`, { body: { email, reason } });
      setMsg({ tone: 'success', text: action === 'suspend-account' ? `${email} is suspended and cannot book. Refund or cancel any tickets separately.` : `${email} can book again.` });
    } catch (e) {
      setMsg({ tone: 'error', text: e instanceof ApiError ? e.message : 'That did not work. Try again.' });
    }
  }
  const ready = email.includes('@') && reason.trim().length >= 3;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Suspend an account</h2>
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">For accounts that resell or pass on tickets. A suspended account cannot book. Admins only.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="sus-email">Account email</label><input id="sus-email" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className="label" htmlFor="sus-reason">Reason (kept in the audit log)</label><input id="sus-reason" className="field" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button className="btn-secondary" disabled={!ready} onClick={() => run('suspend-account')}>Suspend</button>
          <button className="btn-secondary" disabled={!ready} onClick={() => run('reinstate-account')}>Reinstate</button>
        </div>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </div>
    </section>
  );
}

export default function Ops() {
  const profile = useProfile();
  const q = useQuery({ queryKey: ['ops'], enabled: ['ops', 'admin'].includes(profile.data?.role ?? ''), queryFn: () => api<Dash>('ops?action=dashboard') });
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + '01';
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);

  if (profile.isPending) return <Loader />;
  if (!['ops', 'admin'].includes(profile.data?.role ?? '')) return <Navigate to="/" replace />;

  async function statement(partnerId: string, name: string) {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(`/api/ops?action=partner-statement&partnerId=${partnerId}&from=${from}&to=${to}`, { headers: { authorization: `Bearer ${data.session?.access_token}` } });
    const blob = await res.blob();
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name}-statement-${from}-to-${to}.csv` });
    a.click();
  }
  async function ack(id: string) {
    const note = prompt('How did the venue confirm the import? (e.g. "Email from box office, 2:10pm")');
    if (note) { await api(`ops?action=ack-closeoff`, { body: { reportId: id, note } }); q.refetch(); }
  }

  const partners = [...new Map((q.data?.affiliateLinks ?? []).map((l) => [l.partner_id, l.partner_name])).entries()];
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Operations</h1>
        <Link to="/ops/events" className="btn-secondary">Add events</Link>
      </div>
      {q.isPending && <Loader />}
      {q.data && (<>
        {q.data.orderExceptions.length > 0 && (
          <Notice tone="error"><strong>Orders needing attention:</strong> {q.data.orderExceptions.map((o) => `${o.ref} (${o.exception_reason})`).join('; ')}</Notice>
        )}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Partner links</h2>
          <div className="overflow-x-auto card">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr>{['Partner', 'Event', 'Code', 'Visits', 'Unique', 'Sign-ups', 'Opted in', 'Orders', 'Tickets', 'Net sales'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{q.data.affiliateLinks.map((l) => (
                <tr key={l.link_id} className="border-t border-line">
                  <td className="px-3 py-2">{l.partner_name}</td><td className="px-3 py-2">{l.event_title}</td><td className="px-3 py-2 font-mono">{l.code}</td>
                  <td className="px-3 py-2">{l.visits}</td><td className="px-3 py-2">{l.unique_visitors}</td><td className="px-3 py-2">{l.signups}</td>
                  <td className="px-3 py-2">{l.marketing_optins}</td><td className="px-3 py-2">{l.paid_orders}</td><td className="px-3 py-2">{l.tickets_sold}</td>
                  <td className="px-3 py-2">{pounds2(l.net_revenue_pence)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <div className="card flex flex-wrap items-end gap-3 p-4">
            <div><label className="label" htmlFor="from">From</label><input id="from" type="date" className="field" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><label className="label" htmlFor="to">To</label><input id="to" type="date" className="field" value={to} onChange={(e) => setTo(e.target.value)} /></div>
            {partners.map(([id, name]) => <button key={id} className="btn-secondary" onClick={() => statement(id, name)}>Statement: {name}</button>)}
          </div>
        </section>
        <DoorTests events={q.data.upcomingEvents ?? []} />
        {profile.data?.role === 'admin' && <TicketLimits events={q.data.upcomingEvents ?? []} />}
        {profile.data?.role === 'admin' && <AccountSuspension />}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Close-offs waiting for venue confirmation</h2>
          {q.data.closeoffsAwaitingAck.length === 0 ? <p className="text-muted">None.</p> : (
            <ul className="space-y-2">{q.data.closeoffsAwaitingAck.map((r) => (
              <li key={r.id} className="card flex items-center justify-between p-4">
                <span>{r.event.title} · {r.kind} v{r.version} · {r.valid_total} tickets · {r.delivery_status === 'held_test_mode' ? 'test inbox only' : r.delivery_status}</span>
                <button className="btn-secondary" onClick={() => ack(r.id)}>Record confirmation</button>
              </li>))}</ul>
          )}
        </section>
      </>)}
    </div>
  );
}
