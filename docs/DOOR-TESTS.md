# Door tests on staging

Ken makes test purchases on upcoming gigs, gets his order email, and checks that the door pass scans at the venue, with Nathan copied in (30 Nov 2026 meeting). Everything here is Stripe **test mode** and staging only: no real money moves and no venue is emailed by the system.

## Before Stripe is connected: free door-test tickets

Stripe keys are optional. Without them, paid checkout, refunds and the Stripe webhook answer "Card payments are not switched on yet", and everything else runs (sign-up, free orders, wallet, emails, close-offs). So door tests can start now:

1. Paste `supabase/door-test-tickets.sql` into the staging Supabase SQL editor (project files: `migration-morning/9-paste-into-supabase-door-test-tickets.sql`). It adds a £0 **Door test (free)** ticket (2 per order, 10 per show) to every upcoming show, reopens sold-out sample shows, and lists what it added.
2. In Vercel (project `doorstep`, Production and Preview) set `SITE_URL`, `APP_ENV=preview`, `EMAIL_TEST_ALLOWLIST`, `EMAIL_TEST_CC` and `CLOSEOFF_TEST_RECIPIENT` (values in the table below), then redeploy.
3. Ken picks **Door test (free)** on the show page. No payment page appears: the passes are issued at once and the order email follows within 5 minutes. Steps 3 to 6 below are the same.

Refund tests need Stripe. To remove the free tickets afterwards: `update public.ticket_types set active = false where name = 'Door test (free)';`

## Which show (Nathan, 30 Nov 2026)

Ken tests at **The Globe, Cardiff: Retro Electro, Friday 4 December 2026, doors 6:30pm** (real date, from See Tickets). `supabase/sample-bristol-cardiff.sql` puts the only free **Door test (free)** ticket on that show and switches off the free tickets on every other show, so Thursday's all-hands demo shows real prices.

## What happens in a test

1. Ken signs in on staging and buys tickets for the gig with a Stripe test card (`4242 4242 4242 4242`, any future expiry, any CVC, any postcode).
2. Stripe tells our webhook the order is paid. The door passes appear in his Doorstep wallet straight away.
3. Within 5 minutes the cron sends the **order-confirmed** email from `tickets@doorsteptickets.com` through Resend, to Ken (he is on `EMAIL_TEST_ALLOWLIST`) with Nathan on copy (`EMAIL_TEST_CC`). Subject starts `[TEST]`. The email links to the wallet; it never contains the QR code ticket (repo rule).
4. Staff press **Operations → Door tests → Email QR code ticket list to test inbox**. The event's valid tickets go, in the standard close-off CSV, to `CLOSEOFF_TEST_RECIPIENT` only. It is never sent to the venue and does not change the scheduled report numbering. The scheduled preview (doors − 48h), final (doors − 4h) and revisions also go to the same test inbox.
5. Nathan or Ken hands the CSV to the box office to load into their scanner, the same way they load any third-party list.
6. At the door Ken shows the QR in his wallet. If the scanner can't import lists, staff can type the 12-character code (or paste a scan) into **Door tests → Check a door pass code** to see valid or revoked.
7. To test refunds: refund the order in Stripe test mode. The ticket is revoked, the pass disappears from the wallet, and the next report marks it `revoked`.

## QR code ticket format (what the scanner sees)

- QR code, version 1 (21×21 modules), alphanumeric mode, error correction M, 4-module quiet zone, pure black on white, 512 px in the wallet. That is the smallest and most widely readable QR there is; it decodes even when shrunk to 120 px.
- The value is exactly the `barcode` column of the close-off CSV: 12 characters, A–Z and 2–9 without I, O, 0 or 1.
- Any 2D imager reads it (Zebra, Honeywell, Socket Mobile handhelds, phone scanner apps, ticketing apps that import a CSV list). A **1D-only laser scanner cannot read a QR code from any ticket seller**; if a venue only has one of those, note it and tell Nathan.

## One-off setup (Nathan, in Vercel project `doorstep` and Stripe test mode)

The `doorstep` Vercel project's Production slot is the staging site (it uses the staging Supabase project). In **Settings → Environment Variables**, Production and Preview:

| Variable | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | the `sk_test_…` key from Stripe (Test mode → Developers → API keys). Mark Sensitive. Never an `sk_live_` key. |
| `STRIPE_WEBHOOK_SECRET` | the `whsec_…` from the test webhook below. Mark Sensitive. |
| `SITE_URL` | the staging address Ken uses, e.g. `https://test.doorsteptickets.com` |
| `APP_ENV` | `preview` (so only allowlisted testers get real emails) |
| `EMAIL_TEST_ALLOWLIST` | `ken@doorsteptickets.com,nathan@ernestpromotions.com` |
| `EMAIL_TEST_CC` | `nathan@ernestpromotions.com` |
| `CLOSEOFF_TEST_RECIPIENT` | `nathan@ernestpromotions.com,ken@doorsteptickets.com` (internal only, never a venue) |
| `CLOSEOFF_LIVE_SENDING` | `false` |

Stripe (Test mode) → Developers → Webhooks → Add endpoint: `<SITE_URL>/api/webhooks/stripe`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`. (`npm run stripe:setup` creates the same endpoint.) Then redeploy.

Optional, so Ken can use the Door tests panel himself: after Ken has signed up on staging, run in the staging Supabase SQL editor:

```sql
update public.profiles set role = 'ops' where email = 'ken@doorsteptickets.com';
```

## Staging address

Add `test.doorsteptickets.com` as a domain on the `doorstep` Vercel project and a GoDaddy CNAME `test` → the target Vercel shows. Custom domains are not behind Vercel login, so Ken can open it on his phone. `vercel.json` sends `X-Robots-Tag: noindex` on that host so search engines skip it.
