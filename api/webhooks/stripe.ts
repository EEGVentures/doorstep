// POST /api/webhooks/stripe
// The only thing that marks an order paid. The browser's success redirect is never trusted.
// Checks Stripe's signature on the raw body (with Stripe's 5-minute replay window), refuses live-mode
// events until live payments are approved, records every event once and processes it idempotently.
import type Stripe from 'stripe';
import { env } from '../../server/env.js';
import { handler, HttpError, rawBody } from '../../server/http.js';
import { stripe } from '../../server/stripe.js';
import { db } from '../../server/supabase.js';
import { handleStripeEvent } from '../../server/checkout.js';

export const config = { api: { bodyParser: false } };

export default handler(['POST'], async (req, res) => {
  const sig = req.headers['stripe-signature'];
  if (typeof sig !== 'string') throw new HttpError(400, 'NO_SIGNATURE', 'Missing signature');
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new HttpError(503, 'PAYMENTS_OFF', 'Webhook not configured');
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(await rawBody(req), sig, secret);
  } catch {
    throw new HttpError(400, 'BAD_SIGNATURE', 'Signature check failed');
  }

  // A live payment must never issue tickets on a deployment that has not been approved for live billing.
  if (event.livemode && env().ALLOW_LIVE_PAYMENTS !== 'true') {
    console.error(`Live-mode Stripe event ${event.id} refused: ALLOW_LIVE_PAYMENTS is off.`);
    return { received: true, ignored: 'livemode' };
  }

  // Record first. A duplicate delivery of an already processed event is acknowledged and skipped.
  const { data: rec, error: recErr } = await db().from('provider_events')
    .upsert({ provider: 'stripe', event_id: event.id, event_type: event.type }, { onConflict: 'provider,event_id', ignoreDuplicates: false })
    .select('id, processed_at').single();
  if (recErr || !rec) throw new HttpError(500, 'EVENT_LOG_FAILED', 'Could not record the event', true); // Stripe retries
  if (rec.processed_at) return { received: true, duplicate: true };

  try {
    await handleStripeEvent(event);
    await db().from('provider_events').update({ processed_at: new Date().toISOString(), error: null }).eq('id', rec.id);
  } catch (e) {
    await db().from('provider_events').update({ error: String((e as Error).message).slice(0, 500) }).eq('id', rec.id);
    throw e; // 500 makes Stripe retry
  }
  res.status(200).json({ received: true });
});
