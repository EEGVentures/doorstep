// Server-only configuration. Never import this from src/ (browser code).
// Anything prefixed VITE_ is bundled into the browser, so secrets never use that prefix.
import { z } from 'zod';
import { parseServiceAccount } from './googleWalletKey.js';

/** "a@x.com, b@y.com" -> ['a@x.com', 'b@y.com'], lower-cased. */
export const splitEmails = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
/** An optional comma-separated list of email addresses; anything that is not an address fails the config check. */
const emailList = () => z.string().optional()
  .refine((v) => splitEmails(v).every((a) => z.string().email().safeParse(a).success), 'must be comma-separated email addresses')
  .transform(splitEmails);

const schema = z.object({
  SITE_URL: z.string().url().default('http://localhost:5173'),
  APP_ENV: z.enum(['development', 'preview', 'production']).default('development'),

  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),

  // Optional so staging can run free (£0) door tests before Stripe is connected. Without them,
  // paid checkout, refunds and the webhook answer "payments unavailable"; nothing else is affected.
  STRIPE_SECRET_KEY: z.string().startsWith('sk_').optional(),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  // Live keys are refused unless this is explicitly "true". Nathan switches this on, nobody else.
  ALLOW_LIVE_PAYMENTS: z.enum(['true', 'false']).default('false'),

  RESEND_API_KEY: z.string().startsWith('re_').optional(),
  EMAIL_FROM: z.string().default('Doorstep <tickets@doorsteptickets.com>'),
  EMAIL_REPLY_TO: z.string().default('support@doorsteptickets.com'),
  // Outside production, every customer email is redirected here instead.
  EMAIL_SANDBOX_TO: z.string().email().optional(),
  // Staging door tests: these addresses get their own emails outside production (comma-separated),
  // and EMAIL_TEST_CC gets a copy of every email sent outside production. Ignored in production.
  EMAIL_TEST_ALLOWLIST: emailList(),
  EMAIL_TEST_CC: emailList(),
  EMAIL_ASSET_BASE: z.string().url().optional(),
  COMPANY_LEGAL_NAME: z.string().default('Ernest Entertainment Group Ltd'),
  COMPANY_NUMBER: z.string().default('16383359'),
  COMPANY_ADDRESS: z.string().default('1st Floor, 36 King Street, Bristol BS1 4DZ'),

  // Close-off reports: venues only receive them when this is "true" AND the venue is enabled.
  CLOSEOFF_LIVE_SENDING: z.enum(['true', 'false']).default('false'),
  // Internal close-off recipients while live sending is off (comma-separated). Never the venue.
  CLOSEOFF_TEST_RECIPIENT: emailList(),

  CRON_SECRET: z.string().min(16),

  // Google Wallet door passes. The issuer id is not a secret (Pay & Wallet console, 11 Dec 2026).
  // The service account key (the JSON file Google Cloud gives you, raw or base64) is, so it lives in
  // Vercel env vars only. Without it, "Add to Google Wallet" is simply unavailable.
  GOOGLE_WALLET_ISSUER_ID: z.string().regex(/^\d{10,25}$/).default('3388000000023249130'),
  GOOGLE_WALLET_SERVICE_ACCOUNT: z.string().optional().transform((v, ctx) => {
    if (!v) return undefined;
    try { return parseServiceAccount(v); } catch (e) { ctx.addIssue({ code: 'custom', message: (e as Error).message }); return z.NEVER; }
  }),

});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Server configuration is incomplete: ${missing}`);
  }
  const e = parsed.data;
  if (e.STRIPE_SECRET_KEY?.startsWith('sk_live_') && e.ALLOW_LIVE_PAYMENTS !== 'true') {
    throw new Error('Live Stripe key found but ALLOW_LIVE_PAYMENTS is not "true". Use test keys until Nathan approves live billing.');
  }
  cached = e;
  return e;
}

/** For tests only. */
export function resetEnvCache() {
  cached = undefined;
}
