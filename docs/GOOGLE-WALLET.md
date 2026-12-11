# Google Wallet door passes

Approved for launch by Nathan on 30 Nov 2026. Issuer account made by Nathan on 11 Dec 2026 under
Ernest Entertainment Group Ltd (issuer ID `3388000000023249130`, Pay & Wallet merchant ID in the
company IDs sheet). The account starts in **demo mode**: only its admins, developers and listed test
users can save passes, and passes show "[TEST ONLY]" until Google grants publishing access.

## How it works

| Piece | Where |
| --- | --- |
| One `EventTicketClass` per event: name, venue, doors and start, event artwork (brand strip if none), logo, colour, fine print, links | `server/googleWallet.ts` `buildEventClass()` |
| One `EventTicketObject` per valid ticket: holder, ticket type, ticket number, the QR code (same value as the in-app pass), the door pass line | `buildTicketObject()` |
| `POST /api/google-wallet { orderRef }`: checks the order is the caller's, writes class and objects to Google, returns the signed "Save to Google Wallet" link | `api/google-wallet.ts` |
| Wallet page button, one per order; the order email's Google Wallet button (`/wallet?order=REF&add=google`) opens it straight away | `src/pages/Wallet.tsx` `GoogleWalletButton` |
| Refund or cancellation: the order's passes turn to expired | `api/ops.ts` `refundOrder()` → `expireGoogleWalletPasses()` |
| Date, time or venue change: saved passes update | `api/ops.ts` `change-event` → `syncGoogleWalletEvent()` |
| Logo (660×660, Google crops it to a circle) and fallback hero strip (1032×336) | `public/brand/wallet/` |

Rules: the browser only sends an order reference; codes go to Google because they must appear on the
pass, but never into logs or error messages (errors carry the HTTP status and step only, tested in
`tests/unit/google-wallet.test.ts`). Wallet updates never block a refund or an event change.

## Switching it on (Nathan does the console clicks)

1. **Google Cloud project.** In console.cloud.google.com, signed in with the EEG Google account, create a
   project called `doorstep-wallet` (or reuse an EEG one).
2. **Enable the API.** APIs & Services › Library › "Google Wallet API" › Enable.
3. **Service account.** IAM & Admin › Service accounts › Create: name `doorstep-wallet`. No roles needed.
4. **Key.** Open the service account › Keys › Add key › JSON. A file downloads. Don't email it or paste it
   in chat.
5. **Vercel.** Project `doorstep` › Settings › Environment Variables: add `GOOGLE_WALLET_SERVICE_ACCOUNT`
   (Preview first, Production later) and paste the whole JSON file's contents as the value. Add
   `VITE_GOOGLE_WALLET` = `on` to the same environments so the button shows. Then delete the downloaded file.
6. **Link it to the issuer.** pay.google.com/business/console › Google Wallet API › Users: invite the service
   account's email (`doorstep-wallet@<project>.iam.gserviceaccount.com`) with the **Developer** role.
7. **Test users** (demo mode): in the same Users page, add the Google accounts that will test on Android
   (Nathan, Ken). Then buy a £0 door-test ticket on staging and press "Add to Google Wallet".

`GOOGLE_WALLET_ISSUER_ID` defaults to the Doorstep issuer and only needs setting for a different account.

## Publishing access (target: mid-January 2027)

Google's checklist (Event tickets › Test and go live › Request publishing access):

- [ ] Business profile complete in the Pay & Wallet console (business details, payments profile).
- [ ] At least one pass class exists (created automatically by the first staging test save).
- [ ] Pass look signed off by Nathan and tested on a real Android phone.
- [ ] "Add to Google Wallet" button uses Google's official artwork (download from the Google Wallet brand
      guidelines page into `public/brand/wallet/` and swap it into `GoogleWalletButton`; the container
      can't reach Google's download site).
- [ ] Then: Google Wallet API › "Request publishing access" (the button only appears once the above are met).
      Google reviews the issuer account and emails when approved; "[TEST ONLY]" then disappears.
