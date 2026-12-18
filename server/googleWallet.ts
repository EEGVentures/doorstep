// Google Wallet door passes (approved for launch by Nathan, 30 Nov 2026).
//
// One EventTicketClass per event (name, venue, times, artwork, colour) and one EventTicketObject per
// valid ticket (holder, ticket type, the QR code). Classes and objects are written with the Google
// Wallet REST API, then the customer gets a signed "Save to Google Wallet" link that names only the
// object ids, so the link stays short however many tickets are in the order.
//
// Rules kept here:
// - Only the server talks to Google. The service account key lives in a Vercel env var only.
// - QR code ticket values go to Google (they must, to show on the pass) but never into logs or error messages:
//   errors carry the HTTP status and the step, never a request or response body.
// - A refunded or cancelled ticket's pass is expired; a changed event updates its class, so every
//   saved pass shows the new date or venue.
import { createSign } from 'node:crypto';
import { env } from './env.js';
import { db } from './supabase.js';
export { parseServiceAccount } from './googleWalletKey.js';

export const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const SAVE_URL = 'https://pay.google.com/gp/v/save/';

/** Same line as the in-app door pass (Nathan's copy rule, 5 Nov 2026; Google Wallet added 30 Nov). */
export const PASS_LINE = 'Your digital ticket, in the Doorstep app, Apple Wallet and Google Wallet.';
/** Signed off with the pass mock-up. One solid colour only: Google Wallet has no gradients. */
export const PASS_COLOUR = '#1A1030';
const AT_THE_DOOR = 'Show this code to staff. Each code scans once, and the named holder attends.';
const FINE_PRINT = 'Entry is subject to the venue’s conditions. Tickets can’t be refunded for a change of mind. '
  + 'If the event is cancelled, we refund you automatically, booking fees included.';

export type GoogleWalletConfig = { issuerId: string; clientEmail: string; privateKey: string; siteUrl: string };

export class GoogleWalletError extends Error {
  constructor(public status: number, public step: string) {
    super(`Google Wallet ${step} failed (HTTP ${status})`);
  }
}

/** Null when Google Wallet is not set up yet: the feature is then simply unavailable. */
export function googleWalletConfig(): GoogleWalletConfig | null {
  const e = env();
  if (!e.GOOGLE_WALLET_SERVICE_ACCOUNT) return null;
  return { issuerId: e.GOOGLE_WALLET_ISSUER_ID, ...e.GOOGLE_WALLET_SERVICE_ACCOUNT, siteUrl: e.SITE_URL };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** RS256 JWT, signed with the service account key. */
export function signJwt(claims: object, privateKey: string): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(claims));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey);
  return `${head}.${body}.${b64url(sig)}`;
}

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------
// Google ids are "<issuer id>.<suffix>", suffix of letters, digits, '.', '_' or '-'. Our uuids fit.
export const classIdFor = (c: GoogleWalletConfig, eventId: string) => `${c.issuerId}.event-${eventId}`;
export const objectIdFor = (c: GoogleWalletConfig, ticketId: string) => `${c.issuerId}.ticket-${ticketId}`;

// ---------------------------------------------------------------------------
// Pass content
// ---------------------------------------------------------------------------
export type PassEvent = {
  id: string; slug: string; title: string; image_url: string | null;
  starts_at: string; doors_at: string;
  venue: { name: string; city: string; address_line: string | null; postcode: string | null };
};
export type PassTicket = {
  id: string; order_ref: string; position: number; ticket_type: string;
  holder_first_name: string | null; holder_last_name: string | null; barcode: string;
};

const text = (value: string) => ({ defaultValue: { language: 'en-GB', value } });
const absolute = (site: string, url: string) => (/^https?:\/\//.test(url) ? url : new URL(url, site).toString());

export function buildEventClass(c: GoogleWalletConfig, ev: PassEvent) {
  const site = c.siteUrl;
  const address = [ev.venue.address_line, ev.venue.city, ev.venue.postcode].filter(Boolean).join('\n');
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.venue.name, ev.venue.address_line, ev.venue.postcode ?? ev.venue.city].filter(Boolean).join(', '))}`;
  return {
    id: classIdFor(c, ev.id),
    issuerName: 'Doorstep',
    reviewStatus: 'UNDER_REVIEW',
    eventId: ev.id,
    eventName: text(ev.title),
    venue: { name: text(ev.venue.name), address: text(address || ev.venue.city) },
    dateTime: { doorsOpen: ev.doors_at, start: ev.starts_at, doorsOpenLabel: 'DOORS_OPEN' },
    logo: { sourceUri: { uri: `${site}/brand/wallet/google-logo.png` }, contentDescription: text('Doorstep') },
    // The event's own artwork; the Doorstep brand strip when an event has none.
    heroImage: { sourceUri: { uri: absolute(site, ev.image_url ?? '/brand/wallet/hero-default.png') }, contentDescription: text(ev.title) },
    hexBackgroundColor: PASS_COLOUR,
    homepageUri: { uri: `${site}/events/${ev.slug}`, description: 'Event details' },
    linksModuleData: {
      uris: [
        { id: 'directions', uri: maps, description: 'Directions to the venue' },
        { id: 'terms', uri: `${site}/legal/refunds`, description: 'Ticket terms and refunds' },
      ],
    },
    finePrint: text(FINE_PRINT),
    confirmationCodeLabel: 'ORDER_NUMBER',
    multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES',
  };
}

export function buildTicketObject(c: GoogleWalletConfig, eventId: string, t: PassTicket) {
  const holder = [t.holder_first_name, t.holder_last_name].filter(Boolean).join(' ');
  return {
    id: objectIdFor(c, t.id),
    classId: classIdFor(c, eventId),
    state: 'ACTIVE',
    // Same value as the in-app door pass, QR by default (docs/08 section 4).
    barcode: { type: 'QR_CODE', value: t.barcode, alternateText: t.barcode },
    ...(holder ? { ticketHolderName: holder } : {}),
    ticketNumber: `${t.order_ref}-${t.position}`,
    ticketType: text(t.ticket_type),
    reservationInfo: { confirmationCode: t.order_ref },
    groupingInfo: { groupingId: t.order_ref, sortIndex: t.position },
    textModulesData: [
      { id: 'door_pass', header: 'Door pass', body: PASS_LINE },
      { id: 'at_the_door', header: 'At the door', body: AT_THE_DOOR },
    ],
    linksModuleData: {
      uris: [{ id: 'app', uri: `${c.siteUrl}/wallet?order=${encodeURIComponent(t.order_ref)}`, description: 'Open in the Doorstep app' }],
    },
  };
}

/** The "Save to Google Wallet" link for objects that already exist at Google. */
export function saveUrl(c: GoogleWalletConfig, objectIds: string[], now = Date.now()): string {
  const jwt = signJwt({
    iss: c.clientEmail, aud: 'google', typ: 'savetowallet', iat: Math.floor(now / 1000),
    origins: [new URL(c.siteUrl).host],
    payload: { eventTicketObjects: objectIds.map((id) => ({ id })) },
  }, c.privateKey);
  return SAVE_URL + jwt;
}

// ---------------------------------------------------------------------------
// REST calls
// ---------------------------------------------------------------------------
let token: { value: string; expires: number; key: string } | undefined;

async function accessToken(c: GoogleWalletConfig): Promise<string> {
  if (token && token.key === c.clientEmail && token.expires > Date.now() + 60_000) return token.value;
  const iat = Math.floor(Date.now() / 1000);
  const assertion = signJwt({ iss: c.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }, c.privateKey);
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new GoogleWalletError(res.status, 'sign-in');
  const j = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, expires: Date.now() + j.expires_in * 1000, key: c.clientEmail };
  return token.value;
}

/** For tests only. */
export function resetGoogleWalletToken() { token = undefined; }

async function call(c: GoogleWalletConfig, method: 'POST' | 'PATCH', path: string, body: object) {
  const res = await fetch(`${API}/${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken(c)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  await res.arrayBuffer().catch(() => undefined); // drain; the body is never logged or returned
  return res.status;
}

/** Insert, or update when it already exists (HTTP 409). */
async function upsert(c: GoogleWalletConfig, kind: 'eventTicketClass' | 'eventTicketObject', body: { id: string }) {
  let status = await call(c, 'POST', kind, body);
  if (status === 409) status = await call(c, 'PATCH', `${kind}/${encodeURIComponent(body.id)}`, body);
  if (status < 200 || status >= 300) throw new GoogleWalletError(status, `save ${kind === 'eventTicketClass' ? 'event' : 'ticket'}`);
}

/** Patch something that may never have been saved to Google (404 is fine: nothing to update). */
async function patchIfExists(c: GoogleWalletConfig, kind: 'eventTicketClass' | 'eventTicketObject', id: string, body: object) {
  const status = await call(c, 'PATCH', `${kind}/${encodeURIComponent(id)}`, body);
  if (status === 404) return false;
  if (status < 200 || status >= 300) throw new GoogleWalletError(status, `update ${kind === 'eventTicketClass' ? 'event' : 'ticket'}`);
  return true;
}

// ---------------------------------------------------------------------------
// What the app calls
// ---------------------------------------------------------------------------
const EVENT_COLUMNS = 'id, slug, title, image_url, starts_at, doors_at, venue:venues(name, city, address_line, postcode)';

/**
 * Writes the event and the caller's valid tickets in one order to Google, and returns the save link.
 * Returns null when the order has no valid tickets with a code for this user.
 */
export async function googleWalletLinkForOrder(c: GoogleWalletConfig, userId: string, orderRef: string): Promise<string | null> {
  const { data: order } = await db().from('orders').select('id, ref, event_id, ticket_type_name')
    .eq('ref', orderRef).eq('user_id', userId).in('status', ['paid', 'partially_refunded']).maybeSingle();
  if (!order) return null;
  const { data: tickets } = await db().from('tickets')
    .select('id, issued_at, holder_first_name, holder_last_name, barcode:ticket_barcodes(barcode)')
    .eq('order_id', order.id).eq('user_id', userId).eq('status', 'valid').order('issued_at').order('id');
  type Row = { id: string; holder_first_name: string | null; holder_last_name: string | null; barcode: { barcode: string } | { barcode: string }[] | null };
  const rows = ((tickets ?? []) as Row[])
    .map((t, k) => ({ ...t, position: k + 1, code: Array.isArray(t.barcode) ? t.barcode[0]?.barcode : t.barcode?.barcode }))
    .filter((t) => Boolean(t.code));
  if (rows.length === 0) return null;
  const { data: ev } = await db().from('events').select(EVENT_COLUMNS).eq('id', order.event_id).single();
  if (!ev) return null;

  await upsert(c, 'eventTicketClass', buildEventClass(c, ev as unknown as PassEvent));
  const objects = rows.map((t) => buildTicketObject(c, order.event_id, {
    id: t.id, order_ref: order.ref, position: t.position, ticket_type: order.ticket_type_name,
    holder_first_name: t.holder_first_name, holder_last_name: t.holder_last_name, barcode: t.code!,
  }));
  for (const o of objects) await upsert(c, 'eventTicketObject', o);
  return saveUrl(c, objects.map((o) => o.id));
}

/** After a refund or cancellation: every revoked ticket in the order shows as expired in Google Wallet. */
export async function expireGoogleWalletPasses(orderId: string): Promise<number> {
  const c = googleWalletConfig();
  if (!c) return 0;
  const { data } = await db().from('tickets').select('id').eq('order_id', orderId).eq('status', 'revoked');
  let n = 0;
  for (const t of data ?? []) if (await patchIfExists(c, 'eventTicketObject', objectIdFor(c, t.id), { state: 'EXPIRED' })) n++;
  return n;
}

/** After a date, time or venue change: saved passes pick up the new details. */
export async function syncGoogleWalletEvent(eventId: string): Promise<boolean> {
  const c = googleWalletConfig();
  if (!c) return false;
  const { data: ev } = await db().from('events').select(EVENT_COLUMNS).eq('id', eventId).single();
  if (!ev) return false;
  const cls = buildEventClass(c, ev as unknown as PassEvent);
  return patchIfExists(c, 'eventTicketClass', cls.id, cls);
}
