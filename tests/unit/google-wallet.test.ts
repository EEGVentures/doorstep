import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createVerify, generateKeyPairSync } from 'node:crypto';

// Stand-in for Supabase: each table answers with fixed rows, whatever the filters.
const tables: Record<string, unknown> = {};
const from = vi.fn((table: string) => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q;
  q.maybeSingle = async () => ({ data: tables[table] ?? null });
  q.single = async () => ({ data: tables[table] ?? null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [] }).then(ok);
  return q;
});
vi.mock('../../server/supabase.js', () => ({ db: () => ({ from }) }));

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const keyJson = JSON.stringify({ type: 'service_account', client_email: 'wallet@doorstep-test.iam.gserviceaccount.com', private_key: pem });

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(30);
process.env.CRON_SECRET = 'y'.repeat(20);
process.env.SITE_URL = 'https://doorsteptickets.com';
process.env.GOOGLE_WALLET_SERVICE_ACCOUNT = Buffer.from(keyJson).toString('base64');

const gw = await import('../../server/googleWallet.js');
const { resetEnvCache } = await import('../../server/env.js');

const BARCODE = 'ABCDEFGH2345';
const config = { issuerId: '3388000000023249130', clientEmail: 'wallet@doorstep-test.iam.gserviceaccount.com', privateKey: pem, siteUrl: 'https://doorsteptickets.com' };
const event = {
  id: '11111111-1111-4111-8111-111111111111', slug: 'neon-tide-bristol', title: 'Neon Tide', image_url: '/sample/music.jpg',
  starts_at: '2027-01-22T19:45:00+00:00', doors_at: '2027-01-22T19:00:00+00:00',
  venue: { name: 'The Foundry Rooms', city: 'Bristol', address_line: '12 Quay Street', postcode: 'BS1 4XX' },
};
const decode = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

type Call = { method: string; url: string; body: string };
let calls: Call[] = [];
function stubGoogle(answer: (c: Call) => number) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method: string; body: unknown }) => {
    const c = { method: init.method, url, body: String(init.body) };
    calls.push(c);
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
    // An error body that echoes the request back, as some APIs do: it must never reach an error message.
    return new Response(c.body, { status: answer(c) });
  }));
}

beforeEach(() => {
  resetEnvCache();
  gw.resetGoogleWalletToken();
  for (const k of Object.keys(tables)) delete tables[k];
});

describe('Google Wallet configuration', () => {
  it('reads the service account key raw or base64, keeping only the email and key', () => {
    expect(gw.parseServiceAccount(keyJson)).toEqual({ clientEmail: config.clientEmail, privateKey: pem });
    expect(gw.parseServiceAccount(Buffer.from(keyJson).toString('base64')).clientEmail).toBe(config.clientEmail);
    expect(() => gw.parseServiceAccount('{"client_email":"a@b.c"}')).toThrow(/private_key/);
    expect(() => gw.parseServiceAccount('not a key')).toThrow();
  });

  it('uses the Doorstep issuer id by default and is off without a key', () => {
    expect(gw.googleWalletConfig()).toMatchObject({ issuerId: '3388000000023249130', clientEmail: config.clientEmail });
    const saved = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT;
    delete process.env.GOOGLE_WALLET_SERVICE_ACCOUNT;
    resetEnvCache();
    expect(gw.googleWalletConfig()).toBeNull();
    process.env.GOOGLE_WALLET_SERVICE_ACCOUNT = saved;
  });
});

describe('pass content', () => {
  it('builds the event class in the signed-off look', () => {
    const cls = gw.buildEventClass(config, event);
    expect(cls.id).toBe(`3388000000023249130.event-${event.id}`);
    expect(cls.id).toMatch(/^\d+\.[\w.-]+$/);
    expect(cls).toMatchObject({ issuerName: 'Doorstep', hexBackgroundColor: '#1A1030', reviewStatus: 'UNDER_REVIEW' });
    expect(cls.heroImage.sourceUri.uri).toBe('https://doorsteptickets.com/sample/music.jpg');
    expect(cls.logo.sourceUri.uri).toBe('https://doorsteptickets.com/brand/wallet/google-logo.png');
    expect(cls.venue.address.defaultValue.value).toBe('12 Quay Street\nBristol\nBS1 4XX');
    expect(cls.dateTime).toEqual({ doorsOpen: event.doors_at, start: event.starts_at, doorsOpenLabel: 'DOORS_OPEN' });
  });

  it('falls back to the brand strip when the event has no artwork', () => {
    expect(gw.buildEventClass(config, { ...event, image_url: null }).heroImage.sourceUri.uri)
      .toBe('https://doorsteptickets.com/brand/wallet/hero-default.png');
  });

  it('builds one ticket object with the QR code, the holder and the door pass line', () => {
    const o = gw.buildTicketObject(config, event.id, {
      id: '22222222-2222-4222-8222-222222222222', order_ref: 'DS-7K4Q2M', position: 2, ticket_type: 'General admission',
      holder_first_name: 'Alex', holder_last_name: 'Morgan', barcode: BARCODE,
    });
    expect(o.classId).toBe(gw.classIdFor(config, event.id));
    expect(o.barcode).toEqual({ type: 'QR_CODE', value: BARCODE, alternateText: BARCODE });
    expect(o).toMatchObject({ state: 'ACTIVE', ticketHolderName: 'Alex Morgan', ticketNumber: 'DS-7K4Q2M-2', groupingInfo: { groupingId: 'DS-7K4Q2M', sortIndex: 2 } });
    expect(o.textModulesData[0]).toEqual({ id: 'door_pass', header: 'Door pass', body: 'Your digital ticket, in the Doorstep app, Apple Wallet and Google Wallet.' });
  });

  it('never says "free" anywhere on the pass (Ken, 8 Dec 2026)', () => {
    const all = JSON.stringify([gw.buildEventClass(config, event), gw.buildTicketObject(config, event.id, {
      id: 't', order_ref: 'DS-X', position: 1, ticket_type: 'GA', holder_first_name: null, holder_last_name: null, barcode: BARCODE,
    })]);
    expect(all).not.toMatch(/\bfree\b/i);
  });
});

describe('save link', () => {
  it('is a signed savetowallet JWT naming only object ids, never the code', () => {
    const url = gw.saveUrl(config, ['3388000000023249130.ticket-a', '3388000000023249130.ticket-b'], Date.UTC(2026, 11, 11));
    expect(url.startsWith('https://pay.google.com/gp/v/save/')).toBe(true);
    const jwt = url.slice(gw.SAVE_URL.length);
    const [h, b, s] = jwt.split('.');
    expect(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
    expect(decode(jwt)).toEqual({
      iss: config.clientEmail, aud: 'google', typ: 'savetowallet', iat: Math.floor(Date.UTC(2026, 11, 11) / 1000),
      origins: ['doorsteptickets.com'],
      payload: { eventTicketObjects: [{ id: '3388000000023249130.ticket-a' }, { id: '3388000000023249130.ticket-b' }] },
    });
    expect(url).not.toContain(BARCODE);
  });
});

describe('writing passes to Google', () => {
  const order = { id: 'o1', ref: 'DS-7K4Q2M', event_id: event.id, ticket_type_name: 'General admission' };
  const tickets = [
    { id: 't1', holder_first_name: 'Alex', holder_last_name: 'Morgan', barcode: { barcode: BARCODE } },
    { id: 't2', holder_first_name: 'Alex', holder_last_name: 'Morgan', barcode: [{ barcode: 'ZZZZZZZZ2345' }] },
    { id: 't3', holder_first_name: 'Alex', holder_last_name: 'Morgan', barcode: null }, // no code yet: left out
  ];

  it('saves the class and each coded ticket, updating ones that already exist, then links them', async () => {
    Object.assign(tables, { orders: order, tickets, events: event });
    stubGoogle((c) => (c.method === 'POST' && c.url.endsWith('/eventTicketClass') ? 409 : 200));
    const url = await gw.googleWalletLinkForOrder(config, 'user-1', 'DS-7K4Q2M');
    const api = calls.filter((c) => !c.url.includes('oauth2')).map((c) => `${c.method} ${c.url.replace(gw.API, '')}`);
    expect(api).toEqual([
      'POST /eventTicketClass',
      `PATCH /eventTicketClass/${encodeURIComponent(gw.classIdFor(config, event.id))}`,
      'POST /eventTicketObject',
      'POST /eventTicketObject',
    ]);
    expect(decode(url!.slice(gw.SAVE_URL.length)).payload.eventTicketObjects.map((o: { id: string }) => o.id))
      .toEqual([gw.objectIdFor(config, 't1'), gw.objectIdFor(config, 't2')]);
  });

  it('returns nothing for an order that is not the caller’s (or has no coded tickets)', async () => {
    stubGoogle(() => 200);
    expect(await gw.googleWalletLinkForOrder(config, 'someone-else', 'DS-7K4Q2M')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('keeps barcodes out of error messages when Google refuses', async () => {
    Object.assign(tables, { orders: order, tickets, events: event });
    stubGoogle((c) => (c.url.includes('eventTicketObject') ? 400 : 200));
    const err = (await gw.googleWalletLinkForOrder(config, 'user-1', 'DS-7K4Q2M').catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(gw.GoogleWalletError);
    expect(err.message).toBe('Google Wallet save ticket failed (HTTP 400)');
    expect(JSON.stringify({ ...err, message: err.message, stack: err.stack })).not.toContain(BARCODE);
  });

  it('expires refunded tickets’ passes, skipping ones never saved to Google', async () => {
    tables.tickets = [{ id: 't1' }, { id: 't2' }];
    stubGoogle((c) => (c.url.endsWith(encodeURIComponent(gw.objectIdFor(config, 't2'))) ? 404 : 200));
    expect(await gw.expireGoogleWalletPasses('o1')).toBe(1);
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches).toHaveLength(2);
    expect(JSON.parse(patches[0].body)).toEqual({ state: 'EXPIRED' });
  });

  it('updates the event on saved passes after a change', async () => {
    tables.events = { ...event, starts_at: '2027-01-29T19:45:00+00:00' };
    stubGoogle(() => 200);
    expect(await gw.syncGoogleWalletEvent(event.id)).toBe(true);
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(JSON.parse(patch.body).dateTime.start).toBe('2027-01-29T19:45:00+00:00');
  });
});
