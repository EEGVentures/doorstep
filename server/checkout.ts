// Ticket checkout (the only payment on Doorstep since 24 Nov 2026: no membership, no subscriptions).
// Shared by /api/checkout and /api/webhooks/stripe, and kept here so it can be unit tested.
import type Stripe from 'stripe';
import { db } from './supabase.js';
import { cancelPendingOrderEmails, queuePaidOrderEmails } from './orders.js';
import { stripe } from './stripe.js';

/** Stripe's smallest card charge in GBP. Orders between £0.01 and £0.29 cannot be paid by card. */
export const STRIPE_MIN_GBP_PENCE = 30;

/** The only Checkout event types Doorstep acts on. Anything else is acknowledged and ignored. */
export const CHECKOUT_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'charge.refunded',
] as const;

export type OrderForStripe = {
  id: string; ref: string; quantity: number; ticket_type_name: string; unit_price_pence: number; unit_fee_pence: number;
};
export type EventForStripe = { title?: string | null; image_url?: string | null; venue?: { name: string } | null };

/** One line for the tickets and, when there is one, one for the booking fee. Prices come from the order row only. */
export function lineItems(order: OrderForStripe, ev: EventForStripe | null): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const lines: Stripe.Checkout.SessionCreateParams.LineItem[] = [{
    quantity: order.quantity,
    price_data: {
      currency: 'gbp',
      unit_amount: order.unit_price_pence,
      product_data: {
        name: `${ev?.title ?? 'Tickets'} (${order.ticket_type_name})`,
        ...(ev?.venue?.name ? { description: ev.venue.name } : {}),
        ...(ev?.image_url?.startsWith('https://') ? { images: [ev.image_url] } : {}),
      },
    },
  }];
  if (order.unit_fee_pence > 0) {
    lines.push({ quantity: order.quantity, price_data: { currency: 'gbp', unit_amount: order.unit_fee_pence, product_data: { name: 'Booking fee' } } });
  }
  return lines;
}

/**
 * Closes Stripe pages for holds that a newer checkout on the same event has just replaced, so the
 * customer cannot pay twice for one night. Best effort: a page that is already closed is fine.
 */
export async function expireSupersededSessions(userId: string, eventId: string, keepOrderId: string) {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data } = await db().from('orders').select('id, stripe_checkout_session_id')
    .eq('user_id', userId).eq('event_id', eventId).eq('status', 'cancelled')
    .not('stripe_checkout_session_id', 'is', null).gte('created_at', since);
  for (const o of data ?? []) {
    if (o.id === keepOrderId || !o.stripe_checkout_session_id) continue;
    try {
      await stripe().checkout.sessions.expire(o.stripe_checkout_session_id);
    } catch {
      // Already completed or expired: the webhook deals with whichever it was.
    }
  }
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id ?? null);

/** Applies one verified Stripe event. Throwing makes the webhook answer 500, so Stripe retries. */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = event.data.object;
      const orderId = s.metadata?.order_id;
      if (s.mode !== 'payment' || s.metadata?.kind !== 'tickets' || !orderId) return; // not ours
      if (s.payment_status !== 'paid') return; // bank payments that settle later arrive as async_payment_succeeded
      const { data: order, error } = await db().rpc('fulfil_paid_checkout', {
        p_order: orderId, p_session: s.id, p_payment_intent: idOf(s.payment_intent), p_amount_pence: s.amount_total, p_currency: s.currency,
      });
      if (error) throw error;
      if (order.status === 'paid') await queuePaidOrderEmails(order.id);
      if (order.status === 'exception') console.error(`Order ${order.ref} needs attention: ${order.exception_reason}`);
      return;
    }
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const s = event.data.object;
      const orderId = s.metadata?.order_id;
      if (s.mode !== 'payment' || s.metadata?.kind !== 'tickets' || !orderId) return;
      const { data: order } = await db().from('orders').select('reservation_id, stripe_checkout_session_id').eq('id', orderId).maybeSingle();
      // Only the order's own page may release its hold.
      if (order && (!order.stripe_checkout_session_id || order.stripe_checkout_session_id === s.id)) {
        const { error } = await db().rpc('release_reservation', { p_reservation: order.reservation_id, p_status: 'expired' });
        if (error) throw error;
      }
      return;
    }
    case 'charge.refunded': {
      // Covers refunds made in the Stripe dashboard as well as ones made through the ops API.
      const charge = event.data.object;
      const pi = idOf(charge.payment_intent);
      if (!pi) return;
      const { data: order } = await db().from('orders').select('id').eq('stripe_payment_intent_id', pi).maybeSingle();
      if (!order) return; // not a Doorstep ticket payment
      const refunds = await stripe().refunds.list({ charge: charge.id, limit: 100 });
      for (const r of refunds.data.filter((x) => x.status === 'succeeded')) {
        const { data: updated, error } = await db().rpc('record_refund', {
          p_order: order.id, p_amount_pence: r.amount, p_reason: r.metadata?.reason || r.reason || 'Refunded in Stripe', p_stripe_refund_id: r.id, p_actor: null,
        });
        if (error) throw error;
        if (updated.status === 'refunded') await cancelPendingOrderEmails(order.id);
      }
      return;
    }
    default:
      return; // not needed
  }
}
