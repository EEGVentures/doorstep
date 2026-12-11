// POST /api/google-wallet  { orderRef }
// Saves the signed-in customer's valid door passes for one order to Google Wallet and returns the
// "Save to Google Wallet" link ({ url }). The browser sends only the order reference: the server
// checks the order is theirs and builds the pass from the database.
import { z } from 'zod';
import { bodyOf, handler, HttpError } from '../server/http.js';
import { requireUser } from '../server/supabase.js';
import { googleWalletConfig, googleWalletLinkForOrder } from '../server/googleWallet.js';

const Body = z.object({ orderRef: z.string().trim().regex(/^DS-[A-Z0-9]{4,12}$/) });

export default handler(['POST'], async (req) => {
  const user = await requireUser(req);
  const { orderRef } = bodyOf(req, Body.parse);
  const config = googleWalletConfig();
  if (!config) throw new HttpError(503, 'GOOGLE_WALLET_UNAVAILABLE', 'Google Wallet isn’t available yet. Your door pass in the app works at the door.');
  const url = await googleWalletLinkForOrder(config, user.id, orderRef);
  if (!url) throw new HttpError(404, 'NO_PASSES', 'There are no door passes to add for this order.');
  return { url };
});
