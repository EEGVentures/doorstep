import { useState } from 'react';
import { api, ApiError, visitorId } from '@/lib/api';
import { ALL_IN, pounds2 } from '@/lib/format';
import { Notice, PrimaryButton, Quantity } from './ui';

export type TicketTypeView = { id: string; name: string; price_pence: number; fee_pence: number; face_value_pence: number | null; max_per_order: number; available: boolean };

/** Choose tickets and go to Stripe. The server re-prices everything; the numbers here are for display only. */
export function TicketPicker({ types, affiliateCode, maxPerOrder, ctaLabel = 'Book now' }: {
  types: TicketTypeView[]; affiliateCode?: string; maxPerOrder?: number; ctaLabel?: string;
}) {
  const firstAvailable = types.find((t) => t.available);
  const [typeId, setTypeId] = useState(firstAvailable?.id ?? '');
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Accounts made before 8 Dec 2026 confirm their age and name once, here, before their first booking.
  const [needs, setNeeds] = useState<{ age: boolean; name: boolean } | null>(null);
  const t = types.find((x) => x.id === typeId);
  const max = Math.min(t?.max_per_order ?? 6, maxPerOrder ?? 20);

  async function go() {
    if (!t) return;
    setBusy(true); setError(null);
    try {
      const params = new URLSearchParams(window.location.search);
      const { url } = await api<{ url: string }>('checkout', {
        body: { ticketTypeId: t.id, quantity: qty, affiliateCode, visitorId: affiliateCode ? visitorId() : undefined, marketingChannel: params.get('utm_source') ?? undefined },
      });
      window.location.assign(url);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'AGE_UNCONFIRMED' || e.code === 'NAME_REQUIRED')) {
        setNeeds({ age: e.code === 'AGE_UNCONFIRMED' || !!needs?.age, name: e.code === 'NAME_REQUIRED' || !!needs?.name });
      } else {
        setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      }
      setBusy(false);
    }
  }

  if (needs) return <BeforeYouBook needs={needs} onDone={() => { setNeeds(null); go(); }} />;

  if (!firstAvailable) return <Notice>Sold out. Check back, as returned tickets go back on sale.</Notice>;

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="label">Tickets</legend>
        {types.map((x) => (
          <label key={x.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3 ${x.id === typeId ? 'border-ink bg-white' : 'border-line bg-white/60'} ${!x.available ? 'opacity-50' : ''}`}>
            <span className="flex items-center gap-3">
              <input type="radio" name="tt" className="accent-ink" value={x.id} checked={x.id === typeId} disabled={!x.available} onChange={() => { setTypeId(x.id); setQty(1); }} />
              <span><span className="font-medium">{x.name}</span>{!x.available && <span className="ml-2 text-sm text-muted">Sold out</span>}</span>
            </span>
            <span className="text-right">
              <span className="font-semibold">{pounds2(x.price_pence + x.fee_pence)}</span>
              {x.face_value_pence && x.face_value_pence > x.price_pence && <span className="ml-2 text-sm text-muted line-through">{pounds2(x.face_value_pence)}</span>}
              <span className="block text-xs text-muted">{ALL_IN}{x.fee_pence > 0 && <>, incl. {pounds2(x.fee_pence)} booking fee</>}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="flex items-center justify-between">
        <Quantity value={qty} max={max} onChange={setQty} />
        {t && <p className="text-right"><span className="block text-lg font-semibold">Total {pounds2((t.price_pence + t.fee_pence) * qty)}</span><span className="text-xs text-muted">Fees included. Nothing added at checkout.</span></p>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton onClick={go} disabled={busy || !t}>{busy ? 'Holding your tickets' : ctaLabel}</PrimaryButton>
      <p className="text-xs text-muted">We hold your tickets for 30 minutes while you pay. Your door passes appear in your wallet as soon as you pay. Tickets are in your name and can’t be resold or passed on (<a className="link" href="/legal/terms" target="_blank" rel="noopener">terms</a>).</p>
    </div>
  );
}

/** One-off step for older accounts: confirm 18 or over (a yes, not a date of birth) and the name for the tickets. */
function BeforeYouBook({ needs, onDone }: { needs: { age: boolean; name: boolean }; onDone: () => void }) {
  const [adult, setAdult] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = (!needs.age || adult) && (!needs.name || (first.trim() && last.trim()));
  async function save() {
    setBusy(true); setError(null);
    try {
      await api('me', { body: { ...(needs.age ? { confirmAdult: true } : {}), ...(needs.name ? { firstName: first.trim(), lastName: last.trim() } : {}) } });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">Before you book</h3>
      {needs.name && (
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="byb-first">First name</label><input id="byb-first" className="field" autoComplete="given-name" value={first} onChange={(e) => setFirst(e.target.value)} /></div>
          <div><label className="label" htmlFor="byb-last">Last name</label><input id="byb-last" className="field" autoComplete="family-name" value={last} onChange={(e) => setLast(e.target.value)} /></div>
          <p className="col-span-2 text-xs text-muted">Your tickets are in this name.</p>
        </div>
      )}
      {needs.age && (
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-ink" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I’m 18 or over and I agree to the <a className="link" href="/legal/terms" target="_blank" rel="noopener">terms</a>. Tickets are in my name and can’t be resold or passed on.</span>
        </label>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton onClick={save} disabled={busy || !ready}>{busy ? 'One moment' : 'Continue to book'}</PrimaryButton>
    </div>
  );
}
