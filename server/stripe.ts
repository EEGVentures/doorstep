import Stripe from 'stripe';
import { env } from './env.js';
import { db, type Profile } from './supabase.js';
import { HttpError } from './http.js';

let client: Stripe | undefined;
export function stripe(): Stripe {
  if (!client) {
    const key = env().STRIPE_SECRET_KEY;
    // Not connected yet (e.g. staging running free door tests): fail the payment step, not the whole server.
    if (!key) throw new HttpError(503, 'PAYMENTS_OFF', 'Card payments are not switched on yet.', true);
    client = new Stripe(key, { appInfo: { name: 'Doorstep' } });
  }
  return client;
}

/** Finds or creates the Stripe customer for a profile and stores the id. */
export async function ensureCustomer(user: Profile): Promise<string> {
  if (user.stripe_customer_id) return user.stripe_customer_id;
  const customer = await stripe().customers.create(
    {
      email: user.email,
      name: [user.first_name, user.last_name].filter(Boolean).join(' ') || undefined,
      metadata: { user_id: user.id },
    },
    { idempotencyKey: `customer-${user.id}` },
  );
  // Only set it if nobody else did in the meantime.
  await db().from('profiles').update({ stripe_customer_id: customer.id }).eq('id', user.id).is('stripe_customer_id', null);
  const { data } = await db().from('profiles').select('stripe_customer_id').eq('id', user.id).single();
  return data?.stripe_customer_id ?? customer.id;
}


export function formatPence(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}
