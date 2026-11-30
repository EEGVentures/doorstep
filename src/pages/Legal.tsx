import { useParams } from 'react-router-dom';
// Terms and privacy are placeholders until the solicitor-approved versions are ready.
// The refunds page carries the cancellation rule agreed on 30 Nov 2026: 100% of what was paid, booking fee included.
const TITLES: Record<string, string> = { terms: 'Terms of use', privacy: 'Privacy policy', refunds: 'Refunds and cancellations' };
const SUPPORT = <a className="link" href="mailto:support@doorsteptickets.com">support@doorsteptickets.com</a>;

function Refunds() {
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">If an event is cancelled</h2>
        <p>We refund everything you paid, ticket price and booking fees included. It happens automatically, so you don’t need to do anything.</p>
        <p>The money goes back to the card or account you paid with and usually shows on your statement within 5 to 10 working days. We’ll email you when it’s on its way. Your door passes stop working as soon as the refund is made.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">If the date, time or venue changes</h2>
        <p>Your door passes still work for the new details. If you can’t make it, you can ask for a full refund, booking fees included, by the date given in the email we send you about the change.</p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Anything else</h2>
        <p>Write to {SUPPORT} with your order reference. Our team will get back to you.</p>
      </section>
    </div>
  );
}

export default function Legal() {
  const { doc = '' } = useParams();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-3xl font-bold">{TITLES[doc] ?? 'Not found'}</h1>
      {doc === 'refunds'
        ? <Refunds />
        : <p className="text-muted">This page is being finalised and will be published before launch. Questions: {SUPPORT}</p>}
    </div>
  );
}
