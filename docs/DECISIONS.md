# Open decisions (as of 30 Nov 2026)

The code runs with the defaults shown, so none of these blocks Friday.

| # | Decision | Default in the code | Where to change it |
| --- | --- | --- | --- |
| 1 | ~~Monthly membership price~~ | **Withdrawn 24 Nov 2026: no membership or subscription.** | |
| 2 | ~~Prices shown to guests (signed out)?~~ | **Decided 9 Dec 2026 (Ken, Nathan): shown to everyone, from the first screen.** | `prices_public()` + column grant, see `docs/BUYING-AND-PARTNERS.md` |
| 3 | ~~Booking fee refunded when an event is cancelled?~~ | **Decided 30 Nov 2026 (Richard and Nathan): cancelled events get a 100% refund of everything the customer paid, booking fee included, made automatically. Chargeback risk is carried in the forecasts.** | `server/refunds.ts` `cancellationRefundPence()`, used by `api/ops.ts` `refundOrder()`; page `/legal/refunds` |
| 4 | ~~Renewal reminder timing~~ | Withdrawn 24 Nov 2026 (no subscriptions). | |
| 5 | ~~Company footer details for emails~~ | **Set 9 Dec 2026:** Doorstep is a trading name of Ernest Entertainment Group Ltd, company no. 16383359, 1st Floor, 36 King Street, Bristol BS1 4DZ (defaults in `server/env.ts`; `COMPANY_*` env vars override) | `COMPANY_*` env vars |
| 6 | Affiliate commission | Not calculated; statements carry the figures | `server/partners.ts` |
| 7 | QR code ticket format | 12 characters, A–Z and 2–9 without lookalikes, QR | `generate_barcode()` |
| 8 | Email confirmation at sign-up | **Decided 4 Nov: off**, for partner and own traffic alike. Marketing emails should still go only to addresses that have opened or clicked a Doorstep email, since sign-up addresses are not verified. | `supabase/config.toml` |
| 9 | Tramshed real box-office contact | Test recipient nathan@ernestpromotions.com | `venue_closeoff_settings` |
| 10 | Google sign-in (Base44 had it) | Email and password only | Supabase Auth providers |

## Compliance quick wins (Ken, approved 8 Dec 2026)

**Answered by Ken, 9 Dec 2026 (Nathan approved):** Q1 6 per account stays the default, raised per event for family block bookings (admin `/ops` > Ticket limits); Q2 no refund for change of mind; Q3 the account holder attends with every ticket; Q5 an 18+ account holder may book for children at family shows if they attend (assumed, being confirmed with Ken); Q6 prices shown to everyone. Q4 is still open.

| # | Question | Default in the code |
| --- | --- | --- |
| Q1 | Tickets per account per event | 6 (same as the per-order limit), per event in `events.max_tickets_per_account` |
| Q2 | Refund if the customer can't go (change of mind), and the booking fee in that case | Not refunded (draft wording); cancelled or changed events stay 100% incl. booking fee |
| Q3 | Must the account holder attend with every extra ticket they book? | Terms draft says guests come with you |
| Q4 | Refund when tickets are cancelled for resale | Not stated |
| Q5 | Under-18s at family / all-ages shows | Venue's policy, ticket booked by an adult |
| Q6 | Prices for signed-out visitors (decision 2 above) | Still signed-in only; every shown price says "total, fees included" |

## Email placeholders to fill before launch (agreed 5 Nov 2026)

The service emails (ten now that the membership-active and renewal-reminder emails are gone) are being rebuilt in the new app style with clearly marked placeholders, so the design work doesn't wait on these answers. Each placeholder is a `{{TBC:...}}` token that shows highlighted in previews. A launch check will fail the production build while any token remains.

| Placeholder | Appears in | Needed from |
| --- | --- | --- |
| ~~`{{TBC:membership_price}}`~~ | Withdrawn 24 Nov 2026: no membership. | |
| ~~`{{TBC:fee_refund_policy}}`~~ | Resolved 30 Nov 2026: full refund, booking fees included. The event-cancelled, event-changed and refund-issued emails already say so. The solicitor still reviews the full terms. | |
| ~~`{{TBC:renewal_reminder_days}}`~~ | Withdrawn 24 Nov 2026 with the renewal reminder email. | |
| ~~`{{TBC:company_footer}}`~~ | Resolved 9 Dec 2026: Ernest Entertainment Group Ltd details, see decision 5. | |

## Service emails (updated 25 Nov 2026)

- **Door passes on purchase (Nathan, 25 Nov 2026).** The buyer gets their code as soon as they pay, not 48 hours before doors. The order email carries the door passes. Knock-on: codes can be screenshotted or passed on for longer before the show. Each code still scans once, and a refunded ticket's code disappears from the wallet and is revoked for the venue.
- **Day-before reminder dropped (Nathan, 30 Nov 2026).** No `event-reminder` email; the order email is the only one before the show.
- **Google Wallet (Nathan, 30 Nov 2026).** Door passes are offered in Google Wallet as well as Apple Wallet. The order email has both buttons and the door pass line reads "Your digital ticket, in the Doorstep app, Apple Wallet and Google Wallet."
- **No mention of AI in customer support (Nathan, 30 Nov 2026).** Footers say "Our team will get back to you." Don't describe support as AI-assisted anywhere customers or partners can see it.
- Built: welcome, order confirmed (with door passes), event cancelled. Stickers removed (no-orange rule), the tagline underline covers "on your Doorstep.", buttons stack on phones.
- The welcome email is queued by `handle_new_user()` when an account is created. When existing customers are copied over in bulk (for example from Base44), set `skip_welcome: true` in their user metadata so they are not welcomed again.
- Redesigned 25 Nov 2026 to match the finished app: glass panels over the event's own artwork, a baked phone mock-up in the welcome email, and a short door pass GIF (first frame is the still for Outlook). Sources and the asset renderer are in `scripts/email-design/` (`gen.py` writes the templates, `render-assets.mjs` the artwork in `public/email-assets/`).
- Added 25 Nov 2026: password reset (`supabase/templates/recovery.html`, sent by Supabase Auth, needs setting on the hosted project), event changed (sent to every paid order by the admin `change-event` action, which needs a reason and a refund deadline), refund issued (sent when staff refund an order).

## Deliberately not carried over from Base44

- **Referral wallet credit:** holding customer credit raises FCA e-money questions (Ken, 3 Nov). Left out until decided.
- **"Give Back" charity record per order:** the charity mechanism is not approved, so no contribution claims are made.
- **Mailchimp for every buyer:** replaced with consent-based marketing. Transactional email is Resend only.
