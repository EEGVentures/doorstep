// POST /api/me
//   { marketingEmail: boolean, source }   Records marketing consent as an append-only event.
//   { confirmAdult: true }                 Records that the account holder is 18 or over (no date of birth is asked).
//   { firstName, lastName }                Sets the name printed on the account's tickets.
// Any combination can be sent at once. Accounts made before 8 Dec 2026 use the last two at their first booking.
import { z } from 'zod';
import { bodyOf, handler, HttpError } from '../server/http.js';
import { db, requireUser } from '../server/supabase.js';

const POLICY_VERSION = '2026-11-draft';

const Body = z.object({
  marketingEmail: z.boolean().optional(),
  source: z.enum(['signup', 'account', 'affiliate_checkout']).optional(),
  confirmAdult: z.literal(true).optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
});

export default handler(['POST'], async (req) => {
  const user = await requireUser(req);
  const b = bodyOf(req, Body.parse);
  const out: Record<string, unknown> = {};

  if (b.marketingEmail !== undefined) {
    if (!b.source) throw new HttpError(400, 'BAD_REQUEST', 'source is required with marketingEmail.');
    await db().from('consent_events').insert({
      user_id: user.id, channel: 'email', purpose: 'marketing', action: b.marketingEmail ? 'granted' : 'withdrawn',
      policy_version: POLICY_VERSION, source: b.source,
    });
    await db().from('profiles').update({ marketing_email_consent: b.marketingEmail }).eq('id', user.id);
    out.marketingEmail = b.marketingEmail;
  }

  const patch: Record<string, string> = {};
  if (b.confirmAdult) patch.adult_confirmed_at = new Date().toISOString();
  if (b.firstName) patch.first_name = b.firstName;
  if (b.lastName) patch.last_name = b.lastName;
  if (Object.keys(patch).length) {
    const { error } = await db().from('profiles').update(patch).eq('id', user.id);
    if (error) throw new HttpError(500, 'INTERNAL', 'Something went wrong. Please try again.', true);
    out.profileUpdated = true;
  }
  return out;
});
