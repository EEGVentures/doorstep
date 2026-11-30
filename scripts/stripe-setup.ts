// One-off Stripe setup in TEST mode: the webhook endpoint for ticket payments. No subscriptions (model change, 24 Nov 2026).
// Safe to run again: it finds an existing endpoint by URL and updates its events. It also archives the
// old membership product and its monthly/annual prices if an earlier version of this script made them,
// so nothing in the account can start a subscription.
// Usage: STRIPE_SECRET_KEY=sk_test_... SITE_URL=https://<stable test URL> npm run stripe:setup
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY ?? '';
if (!key.startsWith('sk_test_')) {
  console.error('Refusing to run: STRIPE_SECRET_KEY must be a TEST key (sk_test_...). Live setup is a separate, approved step.');
  process.exit(1);
}
const site = process.env.SITE_URL;
const stripe = new Stripe(key);

// No subscriptions (24 Nov 2026). Archive anything the old membership setup created (archived, not deleted,
// so Stripe's history stays intact).
for await (const product of stripe.products.list({ active: true, limit: 100 })) {
  if (product.metadata?.doorstep !== 'membership') continue;
  for await (const price of stripe.prices.list({ product: product.id, active: true, limit: 100 })) {
    await stripe.prices.update(price.id, { active: false });
    console.log(`Archived membership price ${price.id}`);
  }
  await stripe.products.update(product.id, { active: false });
  console.log(`Archived membership product ${product.id}`);
}
const subs = await stripe.subscriptions.list({ status: 'active', limit: 1 });
if (subs.data.length > 0) console.warn('Note: this TEST account still has active subscriptions. Cancel them in the Stripe dashboard; Doorstep no longer uses them.');

if (site) {
  const url = `${site.replace(/\/$/, '')}/api/webhooks/stripe`;
  const events: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
    'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired',
    'charge.refunded',
  ];
  const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
  const found = hooks.data.find((h) => h.url === url);
  if (found) {
    await stripe.webhookEndpoints.update(found.id, { enabled_events: events });
    console.log(`Webhook already exists: ${found.id}. Its signing secret is in the Stripe dashboard.`);
  } else {
    const hook = await stripe.webhookEndpoints.create({ url, enabled_events: events, api_version: '2025-02-24.acacia', description: 'Doorstep' });
    console.log(`Webhook created: ${hook.id}\nSet STRIPE_WEBHOOK_SECRET=${hook.secret} in Vercel (Preview environment).`);
  }
} else {
  console.log('No SITE_URL given, so no webhook was created. For local work use: stripe listen --forward-to localhost:3000/api/webhooks/stripe');
}
