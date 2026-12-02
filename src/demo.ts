/**
 * Clickable preview build (`npm run build:demo`). Not used in production: everything here is behind VITE_DEMO.
 * Answers the app's Supabase and /api calls from sample data so the UI can be tried without a backend.
 * Payments are always refused. Must be the first import in main.tsx so fetch is patched before Supabase loads.
 */
import demoListings from './demo-listings.json';

export const DEMO = import.meta.env.VITE_DEMO === '1';

const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};
/** Opens signed in as a member (company meeting, 3 Dec 2026); the bar can switch to a guest. */
export const demoRole = (): 'guest' | 'member' => (store.get('ds_demo_role') === 'guest' ? 'guest' : 'member');
export const setDemoRole = (r: 'guest' | 'member') => { store.set('ds_demo_role', r); location.reload(); };
/** Clears the walkthrough (bought passes, city, guest/member) so the next person starts fresh. */
export const resetDemo = () => { ['ds_demo_bought', 'ds_demo_role', 'ds_city_v2', 'ds_pass_help'].forEach((k) => store.set(k, null)); location.hash = '#/'; location.reload(); };
/** Price-visibility option under review: 'signed_in' (default, matches the database) or 'everyone'. */
export const demoPrices = (): 'everyone' | 'signed_in' => (store.get('ds_demo_prices') === 'everyone' ? 'everyone' : 'signed_in');
export const setDemoPrices = (v: 'everyone' | 'signed_in') => { store.set('ds_demo_prices', v); location.reload(); };
const guestBlind = () => demoRole() === 'guest' && demoPrices() === 'signed_in';

export function demoSession(): any {
  if (!DEMO || demoRole() !== 'member') return null;
  return { access_token: 'demo', token_type: 'bearer', expires_in: 3600, refresh_token: 'demo',
    user: { id: '00000000-0000-4000-8000-000000000001', email: 'preview@doorsteptickets.com', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' } };
}

// Real shows listed on See Tickets (scripts/sample-events/seetickets.py), the same set as the staging database.
type Listing = { id: string; slug: string; title: string; image_url: string | null; category: string; starts_at: string; doors_at: string;
  status: string; venue_name: string; venue_city: string; venue_address: string; venue_postcode: string; timezone: string; from_price_pence: number;
  price_pence: number; fee_pence: number; face_value_pence: number; tickets_left: number; venue_lat: number; venue_lng: number; flag: string | null };
// Shows already past roll forward a whole number of weeks (same weekday and time), so the preview stays full whenever it is opened.
const WEEK = 7 * 864e5;
const roll = (l: Listing): Listing => {
  const t = Date.parse(l.starts_at), soon = Date.now() + 3 * 3600e3;
  if (t > soon) return l;
  const by = Math.ceil((soon - t) / WEEK) * WEEK;
  return { ...l, starts_at: new Date(t + by).toISOString(), doors_at: new Date(Date.parse(l.doors_at) + by).toISOString() };
};
const listings = (demoListings as Listing[]).map(roll).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
const eventFor = (slug: string) => {
  const l = listings.find((x) => x.slug === slug) ?? listings[1];
  const sold = l.status === 'sold_out';
  return { id: l.id, slug: l.slug, title: l.title, category: l.category, flag: l.flag, image_url: l.image_url, starts_at: l.starts_at, doors_at: l.doors_at, status: l.status,
    description: `${l.category} at ${l.venue_name}, ${l.venue_city}. Sample listing for the preview, taken from See Tickets.`,
    venue: { name: l.venue_name, city: l.venue_city, address_line: l.venue_address, postcode: l.venue_postcode, timezone: 'Europe/London', lat: l.venue_lat, lng: l.venue_lng },
    ticket_types: [
      { id: `${l.id}-ga`, name: 'General admission', price_pence: l.price_pence, fee_pence: l.fee_pence, face_value_pence: l.face_value_pence, capacity: 40,
        sold: sold ? 40 : 40 - l.tickets_left, held: 0, max_per_order: 6, sort_order: 0 },
    ] };
};
// Two passes for the member's wallet: one inside the 48h window (code showing), one still counting down.
const ticket = (l: Listing, barcode: string | null, ref: string) => ({
  id: `t-${l.id}`, status: 'valid', order_ref: ref, ticket_type: 'General admission', event_title: l.title, event_slug: l.slug, image_url: l.image_url,
  starts_at: l.starts_at, doors_at: l.doors_at, reveal_at: new Date(new Date(l.doors_at).getTime() - 48 * 3600e3).toISOString(),
  venue_name: l.venue_name, venue_city: l.venue_city, timezone: 'Europe/London', holder_first_name: 'Preview', holder_last_name: 'Member', barcode,
});
const baseTickets = [ticket(listings[0], 'DS7K2M9QXH4P', 'DS-4F7Q2'), ticket(listings[2], null, 'DS-9C3KD')];
/** Mock checkout (on unless localStorage ds_demo_checkout=0): a mock checkout page, then the bought passes land a moment after "payment". */
const myTickets = () => {
  let bought: { slug: string; qty: number; ref: string; at: number } | null = null;
  try { bought = JSON.parse(store.get('ds_demo_bought') ?? 'null'); } catch { /* ignore */ }
  if (!bought || !bought.at) return baseTickets;
  const l = listings.find((x) => x.slug === bought!.slug) ?? listings[1];
  const fresh = Array.from({ length: bought.qty }, (_, k) => ({ ...ticket(l, null, bought!.ref), id: `t-new-${k}` }));
  return [...fresh, ...baseTickets].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
};

const json = (body: unknown, status = 200, wait = 350) =>
  new Promise<Response>((r) => setTimeout(() => r(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })), wait));

if (DEMO) {
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
    const p = url.pathname;
    if (p.includes('/rest/v1/event_listings') && url.searchParams.get('slug')) {
      const l = listings.find((x) => `eq.${x.slug}` === url.searchParams.get('slug'));
      return json(l ? [{ flag: l.flag }] : [], 200, 200);
    }
    if (p.includes('/rest/v1/event_listings')) return json(guestBlind() ? listings.map((l) => ({ ...l, from_price_pence: null })) : listings, 200, 700);
    if (p.includes('/rest/v1/events')) {
      const ev = eventFor(decodeURIComponent((url.searchParams.get('slug') ?? '').replace(/^eq\./, '')));
      return json(guestBlind() ? { ...ev, ticket_types: ev.ticket_types.map(({ price_pence, fee_pence, face_value_pence, ...t }) => t) } : ev, 200, 300);
    }
    if (p.endsWith('/api/geo')) return json({ city: 'Bristol', country: 'GB', lat: 51.4545, lng: -2.5879 }, 200, 250);
    if (p.includes('/rest/v1/my_tickets')) return json(demoRole() === 'member' ? myTickets() : []);
    if (p.includes('/rest/v1/profiles')) return json({ id: demoSession()?.user.id, email: 'preview@doorsteptickets.com', first_name: 'Preview', last_name: 'Member', role: 'customer', marketing_email_consent: true });
    if (p.includes('/rest/v1/')) return json([]);
    if (p.includes('/auth/v1/')) return json({ error: 'demo' }, 400);
    if (p.endsWith('/api/checkout') && store.get('ds_demo_checkout') !== '0') {
      const b = JSON.parse(String(init?.body ?? '{}')), l = listings.find((x) => b.ticketTypeId?.startsWith(x.id + '-')) ?? listings[1];
      const tt = eventFor(l.slug).ticket_types.find((t) => t.id === b.ticketTypeId)!, qty = b.quantity ?? 1, ref = 'DS-7H2QK';
      store.set('ds_demo_bought', JSON.stringify({ slug: l.slug, qty, ref, at: 0 }));
      const q = new URLSearchParams({ t: l.title, v: `${l.venue_name}, ${l.venue_city}`, img: l.image_url ?? '', when: l.starts_at, qty: String(qty), tt: tt.name, each: String(tt.price_pence + tt.fee_pence), ref });
      return json({ url: `demo/checkout.html?${q}` }, 200, 900);
    }
    if (p.endsWith('/api/checkout')) return json({ error: { code: 'DEMO', message: 'This is a preview, so payments are switched off. In the real app this is where Stripe checkout opens.' } }, 409, 1400);
    if (p.includes('/api/')) return json({ error: { code: 'DEMO', message: 'Not available in the preview.' } }, 409);
    return real(input as RequestInfo, init);
  };
}
