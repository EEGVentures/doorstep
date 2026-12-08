import { useSyncExternalStore } from 'react';

/**
 * Cookie and device-storage consent (Ken's quick wins, 8 Dec 2026). UK PECR: storage that isn't strictly
 * necessary needs a clear yes first. What Doorstep keeps on a device:
 *
 *   Essential (no consent needed): the sign-in session, this consent choice, the city tab you picked and
 *   whether you closed the wallet help panel. Each one keeps you signed in or remembers a choice you made.
 *   Optional ('all'): a random visitor id (ds_vid) used to count unique visitors on partner links.
 *
 * No advertising or analytics trackers are loaded. Marketing email is a separate choice, made when
 * the account is created; this banner never sets it.
 */
export type Consent = 'all' | 'essential';
const KEY = 'ds_consent_v1';
const listeners = new Set<() => void>();
let reopened = false;

const read = (): Consent | null => {
  try { const v = localStorage.getItem(KEY); return v === 'all' || v === 'essential' ? v : null; } catch { return null; }
};

export function getConsent() { return read(); }

export function setConsent(c: Consent) {
  try {
    localStorage.setItem(KEY, c);
    if (c === 'essential') localStorage.removeItem('ds_vid'); // withdrawing consent clears what it allowed
  } catch { /* private mode: the choice lasts for this page only */ }
  reopened = false;
  listeners.forEach((l) => l());
}

/** Footer "Cookie settings" link: show the banner again so the choice can be changed. */
export function reopenConsent() { reopened = true; listeners.forEach((l) => l()); }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** True while the banner should show: no choice made yet, or reopened from the footer. */
export function useConsentPrompt() {
  return useSyncExternalStore(subscribe, () => reopened || read() == null, () => false);
}
