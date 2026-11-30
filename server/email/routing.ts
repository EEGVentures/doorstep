// Who actually receives a customer email. Pure, so it can be unit-tested.
//
// Production: the customer, nobody else.
// Anywhere else (staging, previews): the sandbox inbox, unless the customer is on the test allowlist
// (staff doing door tests, e.g. Ken), who then get their own email. EMAIL_TEST_CC gets a copy of
// every non-production email so a test can be watched. Subjects are marked so nobody mistakes them
// for a real booking.

export type Routing = { to: string[]; cc: string[]; subject: string } | null;

export function routeEmail(o: {
  appEnv: 'development' | 'preview' | 'production';
  customer: string;
  subject: string;
  sandbox?: string;
  allowlist: string[];
  cc: string[];
}): Routing {
  if (o.appEnv === 'production') return { to: [o.customer], cc: [], subject: o.subject };
  const customer = o.customer.trim().toLowerCase();
  const allowed = o.allowlist.includes(customer);
  const to = allowed ? [customer] : o.sandbox ? [o.sandbox] : [];
  if (!to.length) return null; // nowhere safe to send: keep it queued
  const cc = o.cc.filter((a) => !to.includes(a));
  const subject = allowed ? `[TEST] ${o.subject}` : `[${o.appEnv}] ${o.subject} (for ${o.customer})`;
  return { to, cc, subject };
}
