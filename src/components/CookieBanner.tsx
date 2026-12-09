import { Link } from 'react-router-dom';
import { setConsent, useConsentPrompt } from '@/lib/consent';

/**
 * Not a wall: the page works underneath and nothing optional is stored until "Accept all".
 * Both buttons look the same, so saying no is as easy as saying yes (ICO guidance).
 */
export function CookieBanner() {
  const show = useConsentPrompt();
  if (!show) return null;
  return (
    <div role="region" aria-label="Cookie choices" className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="glass mx-auto flex max-w-3xl flex-col gap-3 rounded-3xl p-4 text-sm sm:flex-row sm:items-center sm:gap-5 sm:p-5">
        <p className="flex-1 text-ink">
          We store a little on your device to keep you signed in and remember your choices. With your OK we’ll also count visits from partner links, so we can report back to the organisations that send people to us. No advertising trackers. Marketing emails are a separate choice when you make an account. <Link className="link" to="/legal/privacy">Privacy</Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <button className="btn-secondary !px-4 !py-2 text-sm" onClick={() => setConsent('essential')}>Essential only</button>
          <button className="btn-secondary !px-4 !py-2 text-sm" onClick={() => setConsent('all')}>Accept all</button>
        </div>
      </div>
    </div>
  );
}
