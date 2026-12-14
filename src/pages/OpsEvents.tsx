// Staff event upload (Nathan, 14 Dec 2026): Doorstep team members add events here, one at a time or from
// the template spreadsheet. Partners, promoters and venues have no back end. The server checks the role
// on every call and the database checks every rule (staff_import_events).
import { useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { useProfile } from '@/lib/auth';
import { ALL_IN, pounds2 } from '@/lib/format';
import {
  CATEGORIES, hasFreeWording, parseCsv, parsePounds, rowsToEvents,
  type Cell, type EventInput, type ParsedEvent, type RowProblem,
} from '@/lib/eventImport';
import { Loader, Notice, PrimaryButton } from '@/components/ui';

type ImportResult = {
  committed: boolean;
  failed: number;
  events: { index: number; ok: boolean; errors: string[]; slug: string | null; venue: 'new' | 'existing' | null; venue_name: string }[];
};

const TEMPLATE_XLSX = '/templates/doorstep-event-import-template.xlsx';
const TEMPLATE_CSV = '/templates/doorstep-event-import-template.csv';

const statusLabel = (s: EventInput['status']) => (s === 'on_sale' ? 'On sale' : 'Draft');
const ukDate = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '');

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- one event */

type TicketRow = { name: string; total: string; fee: string; face: string; capacity: string };
const blankTicket = (): TicketRow => ({ name: 'Standard', total: '', fee: '', face: '', capacity: '' });

function SingleEvent() {
  const [f, setF] = useState({
    title: '', category: '', venue: '', city: '', postcode: '', address: '', date: '', doors: '19:00', starts: '19:30',
    description: '', image_url: '', promoter: '', max_per_account: '6', status: 'draft' as EventInput['status'], visibility: 'public' as EventInput['visibility'],
  });
  const [tickets, setTickets] = useState<TicketRow[]>([blankTicket()]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<{ title: string; slug: string; status: string; venue: string | null } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const setTicket = (i: number, k: keyof TicketRow, v: string) => setTickets(tickets.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors([]); setDone(null);
    const local: string[] = [];
    const ticket_types = tickets.map((t, i) => {
      const total = parsePounds(t.total), fee = t.fee.trim() ? parsePounds(t.fee) : 0, face = t.face.trim() ? parsePounds(t.face) : null;
      const capacity = /^\d+$/.test(t.capacity.trim()) ? Number(t.capacity) : NaN;
      if (total == null) local.push(`Ticket ${i + 1}: total price is not a number (e.g. 12.50).`);
      if (fee == null) local.push(`Ticket ${i + 1}: booking fee is not a number.`);
      if (t.face.trim() && face == null) local.push(`Ticket ${i + 1}: face value is not a number.`);
      if (!(capacity >= 1)) local.push(`Ticket ${i + 1}: tickets available must be 1 or more.`);
      return { name: t.name.trim(), total_pence: total ?? 0, fee_pence: fee ?? 0, face_value_pence: face, capacity: capacity >= 1 ? capacity : 0 };
    });
    if ([f.title, f.description, f.promoter, ...tickets.map((t) => t.name)].some(hasFreeWording)) local.push('Remove the word "free". Prices show as the total, fees included.');
    if (local.length) { setErrors(local); return; }

    const event: EventInput = {
      title: f.title.trim(), category: f.category,
      venue: { name: f.venue.trim(), city: f.city.trim(), postcode: f.postcode.trim() || undefined, address: f.address.trim() || undefined },
      date: f.date, doors: f.doors, starts: f.starts,
      description: f.description.trim() || undefined, image_url: f.image_url.trim() || undefined, promoter: f.promoter.trim() || undefined,
      max_per_account: Number(f.max_per_account) || 6, status: f.status, visibility: f.visibility, ticket_types,
    };
    setBusy(true);
    try {
      const r = await api<ImportResult>('ops?action=import-events', { body: { events: [event], commit: true } });
      const res = r.events[0];
      if (r.committed && res?.slug) setDone({ title: event.title, slug: res.slug, status: statusLabel(event.status), venue: res.venue });
      else setErrors(res?.errors?.length ? res.errors : ['The event was not added. Try again.']);
    } catch (err) {
      setErrors([err instanceof ApiError ? err.message : 'The event was not added. Try again.']);
    } finally { setBusy(false); }
  }

  return (
    <form className="space-y-6" onSubmit={submit}>
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Event title" id="ev-title"><input id="ev-title" className="field" required maxLength={140} value={f.title} onChange={set('title')} /></Field></div>
        <Field label="Category" id="ev-cat">
          <select id="ev-cat" className="field" required value={f.category} onChange={set('category')}>
            <option value="" disabled>Choose a category</option>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Promoter" id="ev-prom" hint="Staff only, not shown to customers."><input id="ev-prom" className="field" maxLength={120} value={f.promoter} onChange={set('promoter')} /></Field>
        <Field label="Venue name" id="ev-venue" hint="Matched to an existing venue by name and city."><input id="ev-venue" className="field" required value={f.venue} onChange={set('venue')} /></Field>
        <Field label="Venue city" id="ev-city"><input id="ev-city" className="field" required value={f.city} onChange={set('city')} /></Field>
        <Field label="Venue postcode" id="ev-pc" hint="Only needed for a venue that is new to Doorstep."><input id="ev-pc" className="field uppercase" maxLength={10} value={f.postcode} onChange={set('postcode')} /></Field>
        <Field label="Venue address" id="ev-addr" hint="For a new venue."><input id="ev-addr" className="field" maxLength={200} value={f.address} onChange={set('address')} /></Field>
        <Field label="Date" id="ev-date"><input id="ev-date" type="date" className="field" required value={f.date} onChange={set('date')} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Doors" id="ev-doors"><input id="ev-doors" type="time" className="field" required value={f.doors} onChange={set('doors')} /></Field>
          <Field label="Starts" id="ev-starts"><input id="ev-starts" type="time" className="field" required value={f.starts} onChange={set('starts')} /></Field>
        </div>
        <div className="sm:col-span-2"><Field label="Description" id="ev-desc" hint='Never use the word "free".'><textarea id="ev-desc" className="field min-h-28" maxLength={4000} value={f.description} onChange={set('description')} /></Field></div>
        <Field label="Image URL" id="ev-img" hint="https:// link to artwork without baked-in text."><input id="ev-img" type="url" className="field" value={f.image_url} onChange={set('image_url')} /></Field>
        <Field label="Max tickets per account" id="ev-max" hint="6 unless it's a family block booking show."><input id="ev-max" type="number" min={1} max={50} className="field" value={f.max_per_account} onChange={set('max_per_account')} /></Field>
        <Field label="Status" id="ev-status" hint="Drafts are hidden until you put them on sale.">
          <select id="ev-status" className="field" value={f.status} onChange={set('status')}><option value="draft">Draft</option><option value="on_sale">On sale</option></select>
        </Field>
        <Field label="Visibility" id="ev-vis" hint="Unlisted: reachable by link only.">
          <select id="ev-vis" className="field" value={f.visibility} onChange={set('visibility')}><option value="public">Public</option><option value="unlisted">Unlisted</option></select>
        </Field>
      </div>

      <section className="space-y-3">
        <h3 className="text-lg font-semibold">Ticket types</h3>
        <p className="text-sm text-muted">Total price is what the customer pays per ticket, fees included. The booking fee is part of the total.</p>
        {tickets.map((t, i) => (
          <div key={i} className="card grid gap-3 p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] sm:items-end">
            <Field label="Name" id={`tt-name-${i}`}><input id={`tt-name-${i}`} className="field" required maxLength={80} value={t.name} onChange={(e) => setTicket(i, 'name', e.target.value)} /></Field>
            <Field label="Total £" id={`tt-total-${i}`}><input id={`tt-total-${i}`} inputMode="decimal" className="field" required placeholder="12.50" value={t.total} onChange={(e) => setTicket(i, 'total', e.target.value)} /></Field>
            <Field label="Booking fee £" id={`tt-fee-${i}`}><input id={`tt-fee-${i}`} inputMode="decimal" className="field" placeholder="1.50" value={t.fee} onChange={(e) => setTicket(i, 'fee', e.target.value)} /></Field>
            <Field label="Face value £" id={`tt-face-${i}`}><input id={`tt-face-${i}`} inputMode="decimal" className="field" placeholder="Optional" value={t.face} onChange={(e) => setTicket(i, 'face', e.target.value)} /></Field>
            <Field label="Available" id={`tt-cap-${i}`}><input id={`tt-cap-${i}`} inputMode="numeric" className="field" required placeholder="40" value={t.capacity} onChange={(e) => setTicket(i, 'capacity', e.target.value)} /></Field>
            <button type="button" className="btn-secondary px-4" disabled={tickets.length === 1} onClick={() => setTickets(tickets.filter((_, j) => j !== i))} aria-label={`Remove ticket type ${i + 1}`}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn-secondary" disabled={tickets.length >= 20} onClick={() => setTickets([...tickets, { ...blankTicket(), name: '' }])}>Add another ticket type</button>
      </section>

      {errors.length > 0 && <Notice tone="error"><strong>Not added.</strong><ul className="mt-1 list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
      {done && <Notice tone="success"><strong>{done.title}</strong> added as {done.status.toLowerCase()}{done.venue === 'new' ? ', with a new venue' : ''}. Page: /events/{done.slug}</Notice>}
      <PrimaryButton type="submit" disabled={busy}>{busy ? 'Adding the event' : 'Add event'}</PrimaryButton>
    </form>
  );
}

/* ------------------------------------------------------- spreadsheet import */

async function readFile(file: File): Promise<Cell[][]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') return parseCsv(await file.text());
  if (/\.xlsx$/i.test(file.name)) {
    const { readXlsx } = await import('@/lib/xlsx');
    return readXlsx(new Uint8Array(await file.arrayBuffer()));
  }
  throw new Error('Upload the template as .xlsx or .csv.');
}

function BatchImport() {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<{ events: ParsedEvent[]; problems: RowProblem[] } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'' | 'reading' | 'checking' | 'importing'>('');
  const [error, setError] = useState('');
  const [imported, setImported] = useState<ImportResult | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name); setParsed(null); setPreview(null); setImported(null); setError('');
    setBusy('reading');
    try {
      const result = rowsToEvents(await readFile(file));
      setParsed(result);
      if (result.problems.length === 0 && result.events.length > 0) {
        setBusy('checking');
        setPreview(await api<ImportResult>('ops?action=import-events', { body: { events: result.events.map((x) => x.event), commit: false } }));
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Could not read that file.');
    } finally { setBusy(''); }
  }

  async function commit() {
    if (!parsed) return;
    setBusy('importing'); setError('');
    try {
      const r = await api<ImportResult>('ops?action=import-events', { body: { events: parsed.events.map((x) => x.event), commit: true } });
      if (r.committed) { setImported(r); setPreview(null); setParsed(null); }
      else { setPreview(r); setError('Nothing was imported. Fix the rows marked below and upload the file again.'); }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nothing was imported. Try again.');
    } finally { setBusy(''); }
  }

  const serverProblems = preview?.failed ?? 0;
  const ready = parsed && parsed.problems.length === 0 && preview && serverProblems === 0;
  const ticketCount = parsed?.events.reduce((n, e) => n + e.event.ticket_types.length, 0) ?? 0;

  return (
    <div className="space-y-6">
      <div className="card space-y-4 p-5">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Download the template. One row per ticket type; for a second ticket type, add a row underneath with only the ticket columns filled in.</li>
          <li>Fill it in. Prices are the total the customer pays, fees included. Columns marked * are required. The “How to fill in” tab explains every column.</li>
          <li>Upload it. You’ll see every event and any problems by row before anything is added. Nothing is added until you press Import.</li>
        </ol>
        <div className="flex flex-wrap gap-3">
          <a className="btn-secondary" href={TEMPLATE_XLSX} download>Download template (.xlsx)</a>
          <a className="btn-secondary" href={TEMPLATE_CSV} download>Download template (.csv)</a>
        </div>
        <div>
          <label className="label" htmlFor="imp-file">Upload the filled-in template</label>
          <input id="imp-file" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="field" onChange={onFile} disabled={!!busy} />
        </div>
      </div>

      {busy === 'reading' && <Loader label="Reading the spreadsheet" />}
      {busy === 'checking' && <Loader label="Checking venues and listings" />}
      {error && <Notice tone="error">{error}</Notice>}

      {imported && (
        <Notice tone="success">
          <strong>Imported {imported.events.length} event{imported.events.length === 1 ? '' : 's'}</strong> from {fileName}.
          {' '}{imported.events.filter((e) => e.venue === 'new').length > 0 && `${new Set(imported.events.filter((e) => e.venue === 'new').map((e) => e.venue_name)).size} new venue(s) created. `}
          Drafts stay hidden until they are put on sale.
        </Notice>
      )}

      {parsed && parsed.problems.length > 0 && (
        <section className="space-y-3">
          <Notice tone="error"><strong>{parsed.problems.length} problem{parsed.problems.length === 1 ? '' : 's'} in {fileName}.</strong> Fix these rows in the spreadsheet and upload it again. Nothing has been added.</Notice>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Problem</th></tr></thead>
              <tbody>{parsed.problems.map((p, i) => <tr key={i} className="border-t border-line"><td className="px-3 py-2 font-mono">{p.row}</td><td className="px-3 py-2">{p.message}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      {parsed && parsed.problems.length === 0 && preview && (
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">Preview: {parsed.events.length} event{parsed.events.length === 1 ? '' : 's'}, {ticketCount} ticket type{ticketCount === 1 ? '' : 's'}</h3>
          {serverProblems > 0 && <Notice tone="error"><strong>{serverProblems} event{serverProblems === 1 ? '' : 's'} can’t be added.</strong> Fix the rows marked below and upload the file again. Nothing has been added.</Notice>}
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr>{['Rows', 'Event', 'Venue', 'Date', 'Tickets', 'Status', 'Check'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{parsed.events.map((p, i) => {
                const r = preview.events[i];
                const e = p.event;
                return (
                  <tr key={i} className="border-t border-line align-top">
                    <td className="px-3 py-2 font-mono">{p.rows.join(', ')}</td>
                    <td className="px-3 py-2"><strong>{e.title}</strong><br /><span className="text-muted">{e.category}{e.visibility === 'unlisted' ? ' · Unlisted' : ''}</span></td>
                    <td className="px-3 py-2">{e.venue.name}, {e.venue.city}{r?.venue === 'new' && <><br /><span className="text-muted">New venue ({e.venue.postcode})</span></>}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{ukDate(e.date)}<br /><span className="text-muted">Doors {e.doors} · Starts {e.starts}</span></td>
                    <td className="px-3 py-2">{e.ticket_types.map((t) => <div key={t.name}>{t.name}: {pounds2(t.total_pence)} {ALL_IN} · {t.capacity} available</div>)}<span className="text-muted">Up to {e.max_per_account} per account</span></td>
                    <td className="px-3 py-2">{statusLabel(e.status)}</td>
                    <td className="px-3 py-2">{r?.ok ? 'Ready' : <ul className="list-disc pl-4 text-action">{(r?.errors ?? ['Not checked']).map((m) => <li key={m}>{m}</li>)}</ul>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          <PrimaryButton type="button" disabled={!ready || busy === 'importing'} onClick={commit}>
            {busy === 'importing' ? 'Importing' : `Import ${parsed.events.length} event${parsed.events.length === 1 ? '' : 's'}`}
          </PrimaryButton>
        </section>
      )}
    </div>
  );
}

/* --------------------------------------------------------------------- page */

export default function OpsEvents() {
  const profile = useProfile();
  const [tab, setTab] = useState<'one' | 'batch'>('one');
  if (profile.isPending) return <Loader />;
  if (!['ops', 'admin'].includes(profile.data?.role ?? '')) return <Navigate to="/" replace />;
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link to="/ops" className="text-sm text-muted underline">Operations</Link>
        <h1 className="text-3xl font-bold">Add events</h1>
        <p className="text-muted">Doorstep team only. Add one event with the form, or many at once from the template spreadsheet.</p>
      </div>
      <div className="flex gap-2">
        <button aria-pressed={tab === 'one'} className="cat-chip press" onClick={() => setTab('one')}>One event</button>
        <button aria-pressed={tab === 'batch'} className="cat-chip press" onClick={() => setTab('batch')}>Spreadsheet import</button>
      </div>
      {tab === 'one' ? <SingleEvent /> : <BatchImport />}
    </div>
  );
}
