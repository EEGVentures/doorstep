// Kept apart from googleWallet.ts so env.ts can validate the key without importing the database client.

/**
 * The service account key as Google gives it (the JSON file), pasted raw or base64-encoded.
 * Only client_email and private_key are kept.
 */
export function parseServiceAccount(raw: string): { clientEmail: string; privateKey: string } {
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  let json: { client_email?: unknown; private_key?: unknown };
  try { json = JSON.parse(text); } catch { throw new Error('is not a service account key (JSON or base64 JSON)'); }
  if (typeof json.client_email !== 'string' || typeof json.private_key !== 'string' || !json.private_key.includes('PRIVATE KEY')) {
    throw new Error('is missing client_email or private_key');
  }
  return { clientEmail: json.client_email, privateKey: json.private_key };
}
