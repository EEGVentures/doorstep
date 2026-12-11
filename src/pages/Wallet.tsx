import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { eventDateLong, eventTime } from '@/lib/format';
import { Empty, Loader, Notice, PrimaryLink } from '@/components/ui';
import { api } from '@/lib/api';

type WalletTicket = {
  id: string; status: 'valid' | 'revoked'; order_ref: string; ticket_type: string; event_title: string; event_slug: string;
  image_url: string | null; starts_at: string; doors_at: string; reveal_at: string; venue_name: string; venue_city: string;
  timezone: string; holder_first_name: string | null; holder_last_name: string | null; barcode: string | null;
};

function Qr({ value }: { value: string }) {
  const [src, setSrc] = useState('');
  // Keep the machine-readable area plain: black on white with a quiet zone (architecture doc, barcode section).
  useEffect(() => { QRCode.toDataURL(value, { margin: 4, width: 512, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#FFFFFF' } }).then(setSrc); }, [value]);
  return src ? <img src={src} alt={`Ticket code ${value}`} className="mx-auto w-56 rounded-lg bg-white" /> : <div className="h-56" />;
}

/** Live countdown to doors. Ticks every second inside the last day, every minute before that. */
function useNow(fine: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), fine ? 1000 : 30_000); return () => clearInterval(t); }, [fine]);
  return now;
}
function countdown(ms: number) {
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? [`${d}d`, `${p(h)}h`, `${p(m)}m`] : [`${p(h)}h`, `${p(m)}m`, `${p(sec)}s`];
}

/**
 * Door pass: the ticket is a door. Gable top like the emblem, ink panel, a countdown to doors,
 * the code in the letterbox panel from the moment of purchase (25 Nov 2026), and the gradient doorstep line underneath.
 */
/** Nathan's copy rule (5 Nov 2026): wherever "door pass" appears, follow it with this line. */
export const PASS_LINE = 'Your digital ticket, in the Doorstep app, Apple Wallet and Google Wallet.';

/** Shown once Google Wallet is set up for this deployment (VITE_GOOGLE_WALLET=on; not a secret). */
export const GOOGLE_WALLET_ON = import.meta.env.VITE_GOOGLE_WALLET === 'on';

/**
 * "Add to Google Wallet" for one order. The server checks the order is ours, writes the passes to
 * Google and answers with the save link; we just follow it. Google groups an order's tickets together.
 * TODO before the publishing request: swap the label for Google's official button artwork
 * (public/brand/wallet/, see docs/GOOGLE-WALLET.md).
 */
function GoogleWalletButton({ orderRef, auto }: { orderRef: string; auto: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fired = useRef(false);
  const add = async () => {
    setBusy(true); setError('');
    try {
      const { url } = await api<{ url: string }>('google-wallet', { body: { orderRef } });
      window.location.assign(url);
    } catch (e) {
      setError((e as Error).message); setBusy(false);
    }
  };
  // From the order email's Google Wallet button (/wallet?order=REF&add=google): go straight there.
  useEffect(() => { if (auto && !fired.current) { fired.current = true; void add(); } }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-3 text-center">
      <button type="button" onClick={add} disabled={busy} aria-label="Add to Google Wallet"
        className="press inline-flex min-h-[48px] items-center gap-2 rounded-full bg-black px-6 font-medium text-white disabled:opacity-60">
        {busy ? 'Opening Google Wallet…' : 'Add to Google Wallet'}
      </button>
      {error && <p className="mt-2 text-sm text-muted" role="alert">{error}</p>}
    </div>
  );
}

function DoorPass({ t, walletButton }: { t: WalletTicket; walletButton?: React.ReactNode }) {
  const doors = new Date(t.doors_at).getTime();
  const now = useNow(doors - Date.now() < 86400e3);
  const left = countdown(doors - now);
  const revealed = Boolean(t.barcode);
  const revoked = t.status === 'revoked';
  return (
    <li className={`door-pass-wrap ${revoked ? 'opacity-60' : ''}`}>
      <article className="door-pass text-white">
        {t.image_url && <img src={t.image_url} alt="" className="door-pass-photo" />}
        <div className="relative flex items-center justify-between px-6 pt-14 text-xs text-white/70">
          <span className="inline-flex min-w-0 items-center gap-2"><img src="/brand/doorstep-emblem-v4-white.png" alt="" className="h-5 w-5 shrink-0" />
            <span className="min-w-0"><span className="block font-medium text-white/85">Door pass</span><span className="block text-[11px] leading-snug text-white/60">{PASS_LINE}</span></span></span>
          <span className="shrink-0 self-start tabular-nums">{t.order_ref}</span>
        </div>
        <div className="relative space-y-1 px-6 pt-6">
          <p className="text-sm tabular-nums text-white/75">{eventDateLong(t.starts_at, t.timezone)}</p>
          <h2 className="font-display text-2xl font-semibold leading-tight text-white sm:text-3xl" style={{ textWrap: 'balance' }}>{t.event_title}</h2>
          <p className="text-white/80">{t.venue_name}, {t.venue_city}</p>
        </div>
        <div className="relative px-6 pt-6">
          {left ? (
            <>
              <p className="text-sm text-white/70">Doors open in</p>
              <p className="font-display text-4xl font-semibold tabular-nums tracking-tight text-white" aria-live="off">
                {left.map((x, k) => <span key={k} className={k ? 'ml-3' : ''}>{x}</span>)}
              </p>
            </>
          ) : <p className="font-display text-2xl font-semibold text-white">Doors are open. Have a good night.</p>}
          <p className="mt-1 text-sm tabular-nums text-white/70">Doors {eventTime(t.doors_at, t.timezone)} · Starts {eventTime(t.starts_at, t.timezone)}</p>
        </div>
        <div className="relative p-3 pt-6">
          <div className="letterbox rounded-[22px] bg-white p-5 text-center text-ink">
            {revoked ? <p className="font-medium">This pass was refunded or cancelled and no longer opens the door.</p>
              : revealed ? (<><Qr value={t.barcode!} /><p className="mt-2 font-mono text-lg tracking-[0.2em]">{t.barcode}</p><p className="text-xs text-muted">Show this at the door. Brightness up helps.</p></>)
              : (
                <div className="py-4">
                  <p className="font-semibold">Your code is on its way</p>
                  <p className="text-sm text-muted">It appears here as soon as your payment is confirmed, usually within a minute.</p>
                </div>
              )}
            <p className="mt-3 border-t border-line pt-3 text-xs text-muted">{t.ticket_type} · {[t.holder_first_name, t.holder_last_name].filter(Boolean).join(' ')}</p>
          </div>
        </div>
      </article>
      <span className="doorstep-line" aria-hidden="true" />
      {!revoked && revealed && walletButton}
    </li>
  );
}

/** What a door pass is, in three steps. Collapsible once you've read it (remembered on this device). */
function PassExplainer() {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('ds_pass_help') !== 'closed'; } catch { return true; } });
  const toggle = () => { setOpen((o) => { try { localStorage.setItem('ds_pass_help', o ? 'closed' : 'open'); } catch { /* fine */ } return !o; }); };
  const steps = [
    ['Booked', 'Your pass and its code appear here as soon as you pay, counting down to doors.'],
    ['Add it to your phone wallet', 'Apple Wallet or Google Wallet, so it’s ready for the night.'],
    ['Show it at the door', 'Staff scan the code on your phone. Turn your brightness up and you’re in.'],
  ];
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="pass-help">
      <div className="flex items-center justify-between gap-3">
        <h2 id="pass-help" className="text-lg font-semibold">How door passes work</h2>
        <button className="press text-sm font-medium text-muted underline underline-offset-4" onClick={toggle} aria-expanded={open}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open && (
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {steps.map(([title, body], k) => (
            <li key={title} className="flex gap-3">
              <span className="num-dot" aria-hidden="true">{k + 1}</span>
              <span><span className="block font-medium text-ink">{title}</span><span className="block text-sm text-muted">{body}</span></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function Wallet() {
  const { session, ready } = useAuth();
  const [params] = useSearchParams();
  const q = useQuery({
    queryKey: ['wallet'],
    enabled: Boolean(session),
    refetchInterval: params.get('paid') ? 3000 : 60_000, // right after payment, poll until the webhook has issued tickets
    queryFn: async () => {
      const { data, error } = await supabase.from('my_tickets').select('*').order('starts_at');
      if (error) throw error;
      return data as WalletTicket[];
    },
  });
  if (!ready) return <Loader />;
  // Keep ?order=…&add=google through sign-in, so the order email's wallet buttons still land.
  if (!session) return <Navigate to={`/signin?next=${encodeURIComponent(`/wallet${window.location.search}`)}`} replace />;

  const paidRef = params.get('order');
  const upcoming = (q.data ?? []).filter((t) => new Date(t.starts_at).getTime() > Date.now() - 6 * 3600_000);
  const waiting = params.get('paid') && paidRef && !upcoming.some((t) => t.order_ref === paidRef);

  return (
    <div className="ambient space-y-6">
      <div>
        <h1 className="text-3xl font-bold sm:text-4xl">Your door passes</h1>
        <p className="text-muted">{PASS_LINE}</p>
      </div>
      <PassExplainer />
      {waiting && <Notice>Payment received. We’re issuing your passes for order {paidRef}; this takes a few seconds.</Notice>}
      {q.isPending && <Loader label="Loading your passes" />}
      {q.isError && <div className="card flex items-center justify-between gap-3 p-6"><p className="font-medium">We couldn’t load your passes.</p><button className="btn-secondary !py-2" onClick={() => q.refetch()}>Try again</button></div>}
      {q.isSuccess && upcoming.length === 0 && !waiting && <Empty title="No nights booked yet"><div className="mt-4"><PrimaryLink to="/">Find a night out</PrimaryLink></div></Empty>}
      <ul className="grid gap-8 md:grid-cols-2 lg:max-w-4xl">
        {upcoming.map((t, k) => {
          // One Google Wallet button per order, under its first pass.
          const first = upcoming.findIndex((x) => x.order_ref === t.order_ref) === k;
          const button = GOOGLE_WALLET_ON && first
            ? <GoogleWalletButton orderRef={t.order_ref} auto={params.get('add') === 'google' && paidRef === t.order_ref} />
            : undefined;
          return <DoorPass key={t.id} t={t} walletButton={button} />;
        })}
      </ul>
    </div>
  );
}
