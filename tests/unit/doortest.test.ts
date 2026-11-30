import { describe, expect, it } from 'vitest';
import { routeEmail } from '../../server/email/routing.js';
import { normaliseDoorCode } from '../../server/doorcheck.js';
import { resetEnvCache, env } from '../../server/env.js';

const base = { subject: 'Your tickets', sandbox: 'nathan@example.com', allowlist: ['ken@example.com'], cc: ['nathan@example.com'] };

describe('who receives a customer email', () => {
  it('production: the customer only, never the test cc', () => {
    expect(routeEmail({ ...base, appEnv: 'production', customer: 'someone@example.org' }))
      .toEqual({ to: ['someone@example.org'], cc: [], subject: 'Your tickets' });
  });
  it('staging: an allowlisted tester gets their own email, marked TEST, with the cc copied', () => {
    expect(routeEmail({ ...base, appEnv: 'preview', customer: 'Ken@Example.com', sandbox: 'other@example.com' }))
      .toEqual({ to: ['ken@example.com'], cc: ['nathan@example.com'], subject: '[TEST] Your tickets' });
  });
  it('staging: anyone else goes to the sandbox, never to the real address', () => {
    const r = routeEmail({ ...base, appEnv: 'preview', customer: 'real.customer@example.org' });
    expect(r?.to).toEqual(['nathan@example.com']);
    expect(r?.cc).toEqual([]); // sandbox and cc are the same inbox: no duplicate
    expect(r?.subject).toBe('[preview] Your tickets (for real.customer@example.org)');
  });
  it('staging with no sandbox and not allowlisted: held, not sent', () => {
    expect(routeEmail({ ...base, appEnv: 'preview', customer: 'x@example.org', sandbox: undefined })).toBeNull();
  });
});

describe('door pass codes', () => {
  it('accepts what a scanner or a person types', () => {
    expect(normaliseDoorCode('abcd efgh-jk23')).toBe('ABCDEFGHJK23');
  });
  it('refuses anything that cannot be a Doorstep code', () => {
    for (const bad of ['', 'ABCDEFGHJK2', 'ABCDEFGHJK234', 'ABCDEFGHJK0O', "' or 1=1 --"]) expect(normaliseDoorCode(bad)).toBeNull();
  });
});

describe('test inbox settings', () => {
  const minimal = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k'.repeat(30), STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', CRON_SECRET: 'c'.repeat(20) };
  const withEnv = (extra: Record<string, string>) => {
    const saved = { ...process.env };
    Object.assign(process.env, minimal, extra);
    resetEnvCache();
    try { return env(); } finally { process.env = saved; resetEnvCache(); }
  };
  it('reads comma-separated lists', () => {
    const e = withEnv({ CLOSEOFF_TEST_RECIPIENT: 'nathan@example.com, Ken@Example.com', EMAIL_TEST_ALLOWLIST: 'ken@example.com' });
    expect(e.CLOSEOFF_TEST_RECIPIENT).toEqual(['nathan@example.com', 'ken@example.com']);
    expect(e.EMAIL_TEST_ALLOWLIST).toEqual(['ken@example.com']);
    expect(e.EMAIL_TEST_CC).toEqual([]);
  });
  it('refuses a list with something that is not an address', () => {
    expect(() => withEnv({ EMAIL_TEST_CC: 'nathan@example.com, venue box office' })).toThrow(/EMAIL_TEST_CC/);
  });
});

describe('staging without Stripe', () => {
  it('starts without Stripe keys, so free door tests and emails still run', async () => {
    const saved = { ...process.env };
    for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']) delete process.env[k];
    Object.assign(process.env, { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k'.repeat(30), CRON_SECRET: 'c'.repeat(20) });
    resetEnvCache();
    try {
      expect(env().STRIPE_SECRET_KEY).toBeUndefined();
      const { stripe } = await import('../../server/stripe.js');
      expect(() => stripe()).toThrow(/not switched on/);
    } finally { process.env = saved; resetEnvCache(); }
  });
});
