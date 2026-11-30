import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';

// Stand-ins for Supabase and Stripe so the webhook logic can run without either.
const rpc = vi.fn();
const single = { reservation_id: 'res_1', stripe_checkout_session_id: 'cs_own' as string | null };
const from = vi.fn(() => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'not', 'gte', 'update']) q[m] = () => q;
  q.maybeSingle = async () => ({ data: single });
  return q;
});
vi.mock('../../server/supabase.js', () => ({ db: () => ({ rpc, from }) }));
const queuePaidOrderEmails = vi.fn(async () => {});
vi.mock('../../server/orders.js', () => ({ queuePaidOrderEmails, cancelPendingOrderEmails: vi.fn() }));
vi.mock('../../server/stripe.js', () => ({ stripe: () => ({ refunds: { list: async () => ({ data: [] }) }, checkout: { sessions: { expire: vi.fn() } } }) }));

const { handleStripeEvent, lineItems, CHECKOUT_EVENTS } = await import('../../server/checkout.js');

const session = (o: Partial<Stripe.Checkout.Session>) => ({
  id: 'cs_own', mode: 'payment', payment_status: 'paid', amount_total: 3300, currency: 'gbp', payment_intent: 'pi_1',
  metadata: { order_id: 'ord_1', order_ref: 'DS-ABCDEF', kind: 'tickets' }, ...o,
});
const evt = (type: string, obj: object) => ({ id: 'evt_1', type, livemode: false, data: { object: obj } }) as unknown as Stripe.Event;

beforeEach(() => {
  rpc.mockReset();
  queuePaidOrderEmails.mockClear();
  single.stripe_checkout_session_id = 'cs_own';
});

describe('ticket checkout line items', () => {
  it('prices from the order row only: tickets plus a booking fee line', () => {
    const lines = lineItems({ id: 'o', ref: 'DS-X', quantity: 2, ticket_type_name: 'GA', unit_price_pence: 1500, unit_fee_pence: 150 },
      { title: 'Aswad', image_url: 'https://img.example/a.jpg', venue: { name: 'Tramshed' } });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 2, price_data: { currency: 'gbp', unit_amount: 1500, product_data: { name: 'Aswad (GA)', description: 'Tramshed' } } });
    expect(lines[1]).toMatchObject({ quantity: 2, price_data: { unit_amount: 150, product_data: { name: 'Booking fee' } } });
    expect(JSON.stringify(lines)).not.toMatch(/recurring|subscription/);
  });
  it('no fee line when there is no fee, and no non-https images', () => {
    const lines = lineItems({ id: 'o', ref: 'DS-X', quantity: 1, ticket_type_name: 'GA', unit_price_pence: 900, unit_fee_pence: 0 }, { title: 'T', image_url: '/sample/x.jpg' });
    expect(lines).toHaveLength(1);
    expect(lines[0].price_data?.product_data).not.toHaveProperty('images');
  });
  it('listens for no subscription events', () => {
    expect(CHECKOUT_EVENTS.some((e) => e.includes('subscription') || e.includes('invoice'))).toBe(false);
  });
});

describe('Stripe webhook handling', () => {
  it('a paid ticket session goes through the database checks and queues the order email', async () => {
    rpc.mockResolvedValueOnce({ data: { id: 'ord_1', ref: 'DS-ABCDEF', status: 'paid' }, error: null });
    await handleStripeEvent(evt('checkout.session.completed', session({})));
    expect(rpc).toHaveBeenCalledWith('fulfil_paid_checkout', { p_order: 'ord_1', p_session: 'cs_own', p_payment_intent: 'pi_1', p_amount_pence: 3300, p_currency: 'gbp' });
    expect(queuePaidOrderEmails).toHaveBeenCalledWith('ord_1');
  });
  it('an exception (wrong session, amount or currency) sends no confirmation', async () => {
    rpc.mockResolvedValueOnce({ data: { id: 'ord_1', ref: 'DS-ABCDEF', status: 'exception', exception_reason: 'x' }, error: null });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await handleStripeEvent(evt('checkout.session.completed', session({})));
    expect(queuePaidOrderEmails).not.toHaveBeenCalled();
    log.mockRestore();
  });
  it('waits for bank payments to settle, and ignores sessions that are not ticket orders', async () => {
    await handleStripeEvent(evt('checkout.session.completed', session({ payment_status: 'unpaid' })));
    await handleStripeEvent(evt('checkout.session.completed', session({ mode: 'subscription' })));
    await handleStripeEvent(evt('checkout.session.completed', session({ metadata: { order_id: 'ord_1' } })));
    expect(rpc).not.toHaveBeenCalled();
  });
  it('a database error is thrown so Stripe retries', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('db down') });
    await expect(handleStripeEvent(evt('checkout.session.completed', session({})))).rejects.toThrow('db down');
  });
  it('an expired or failed page releases its own hold only', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await handleStripeEvent(evt('checkout.session.expired', session({ payment_status: 'unpaid' })));
    await handleStripeEvent(evt('checkout.session.async_payment_failed', session({ payment_status: 'unpaid' })));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith('release_reservation', { p_reservation: 'res_1', p_status: 'expired' });
    rpc.mockClear();
    await handleStripeEvent(evt('checkout.session.expired', session({ id: 'cs_someone_else' })));
    expect(rpc).not.toHaveBeenCalled();
  });
});
