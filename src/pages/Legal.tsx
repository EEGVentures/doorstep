import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
// Terms are a DRAFT (Ken's compliance quick wins, approved 8 Dec 2026) until a solicitor has reviewed them.
// The full privacy policy is still being written; its cookies section is live because the cookie banner links to it.
// The refunds page carries the cancellation rule agreed on 30 Nov 2026: 100% of what was paid, booking fee included.
const TITLES: Record<string, string> = { terms: 'Terms of use', privacy: 'Privacy policy', refunds: 'Refunds and cancellations' };
const SUPPORT = <a className="link" href="mailto:support@doorsteptickets.com">support@doorsteptickets.com</a>;

/** A point still to be decided. Shown highlighted so nobody mistakes the draft for final wording. */
const Tbc = ({ children }: { children: ReactNode }) => (
  <span className="rounded bg-[#FFF3B0] px-1 text-ink">To confirm: {children}</span>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2"><h2 className="text-xl font-semibold">{title}</h2>{children}</section>
);

function Terms() {
  return (
    <div className="space-y-6">
      <p className="rounded-2xl border border-line bg-white p-4 text-sm"><strong>Draft for legal review.</strong> These terms are not yet in force and will be checked by our solicitor before Doorstep opens.</p>
      <Section title="Who we are">
        <p>Doorstep is a trading name of Ernest Entertainment Group Ltd, a company registered in England and Wales (company no. 16383359), 1st Floor, 36 King Street, Bristol BS1 4DZ. You can reach us at {SUPPORT}.</p>
      </Section>
      <Section title="Your account">
        <ul className="list-disc space-y-1 pl-5">
          <li>You must be 18 or over to have a Doorstep account and to book. We ask you to confirm this when you sign up. We don’t ask for your date of birth.</li>
          <li>One account per person. Use your real first and last name, because your tickets are issued in that name.</li>
          <li>Keep your password to yourself. You’re responsible for bookings made on your account.</li>
        </ul>
      </Section>
      <Section title="Prices">
        <p>Every price we show is the total you pay for each ticket, fees included. Any booking fee is part of that price and is shown separately before you pay. Nothing is added at checkout.</p>
      </Section>
      <Section title="Your tickets are named and can’t be transferred">
        <ul className="list-disc space-y-1 pl-5">
          <li>Tickets are issued in the account holder’s name. The venue receives that name with each ticket.</li>
          <li>Tickets are for your own use and the guests you book for, who come with you. <Tbc>whether the account holder must attend with any extra tickets they book</Tbc></li>
          <li>You may not sell, resell, swap, give away or pass on a ticket, or offer it on any resale or marketplace site, at any price.</li>
          <li>There is a limit on how many tickets one account can book for each event, across all its orders. The limit is shown when you book.</li>
        </ul>
      </Section>
      <Section title="If tickets are resold or passed on">
        <p>If we believe an account has resold or passed on tickets, used more than one account to get round a limit, or booked using automated tools, we may suspend or close that account and cancel the tickets involved. A cancelled ticket stops working at the door. <Tbc>whether cancelled tickets in these cases are refunded</Tbc></p>
      </Section>
      <Section title="Refunds">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Event cancelled:</strong> we refund everything you paid, ticket price and booking fee included, automatically.</li>
          <li><strong>Date, time or venue changed:</strong> your tickets still work. If you can’t make the new details, you can ask for a full refund, booking fee included, by the date in our email about the change.</li>
          <li><strong>Can’t go for another reason:</strong> <Tbc>whether tickets, and the booking fee, are refunded if you change your mind. Draft assumes not: tickets for a set date are not covered by the 14-day cancellation right</Tbc></li>
        </ul>
        <p>Full details are on our <a className="link" href="/legal/refunds">refunds page</a>.</p>
      </Section>
      <Section title="At the event">
        <p>The venue’s own entry conditions apply, including any age limits and searches. The venue may ask for ID. Under-18s can come only if the venue allows it, with a ticket booked by an adult account holder. <Tbc>age rules for family and all-ages events</Tbc></p>
      </Section>
      <Section title="Questions">
        <p>Write to {SUPPORT}. Our team will get back to you.</p>
      </Section>
    </div>
  );
}

function Refunds() {
  return (
    <div className="space-y-6">
      <Section title="If an event is cancelled">
        <p>We refund everything you paid, ticket price and booking fees included. It happens automatically, so you don’t need to do anything.</p>
        <p>The money goes back to the card or account you paid with and usually shows on your statement within 5 to 10 working days. We’ll email you when it’s on its way. Your door passes stop working as soon as the refund is made.</p>
      </Section>
      <Section title="If the date, time or venue changes">
        <p>Your door passes still work for the new details. If you can’t make it, you can ask for a full refund, booking fees included, by the date given in the email we send you about the change.</p>
      </Section>
      <Section title="Is the booking fee refundable?">
        <p>Yes, whenever your ticket is refunded for one of the reasons above, the booking fee is refunded with it.</p>
        <p><Tbc>whether anything is refunded if you can’t go for another reason</Tbc></p>
      </Section>
      <Section title="Anything else">
        <p>Write to {SUPPORT} with your order reference. Our team will get back to you.</p>
      </Section>
    </div>
  );
}

function Privacy() {
  return (
    <div className="space-y-6">
      <p className="text-muted">Our full privacy policy is being finalised and will be published before launch. Doorstep is a trading name of Ernest Entertainment Group Ltd. Questions: <a className="link" href="mailto:privacy@doorsteptickets.com">privacy@doorsteptickets.com</a></p>
      <Section title="What we don’t collect">
        <p>We don’t ask for your date of birth or your home address. To book, we need your name (it goes on your tickets), your email address and a yes that you’re 18 or over. Card payments are taken by Stripe on its own secure page, so your card details never reach our systems.</p>
      </Section>
      <Section title="What venues receive">
        <p>For each ticket, the venue gets the ticket ID and the ticket holder’s first and last name, so they can let you in. Nothing else about you.</p>
      </Section>
      <Section title="Cookies and storage on your device">
        <p>We don’t use advertising or analytics trackers. We keep a few small items on your device:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Always on, because the site needs them:</strong> your sign-in, your cookie choice, the city you picked and whether you closed the wallet help panel.</li>
          <li><strong>Only if you choose “Accept all”:</strong> a random visitor number, used to count unique visitors arriving from partner links so we can report numbers to those partners. It isn’t linked to your name.</li>
        </ul>
        <p>You can change your choice at any time with “Cookie settings” at the bottom of every page. Marketing emails are a separate choice, made when you create an account or on your account page.</p>
      </Section>
    </div>
  );
}

export default function Legal() {
  const { doc = '' } = useParams();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-3xl font-bold">{TITLES[doc] ?? 'Not found'}</h1>
      {doc === 'refunds' ? <Refunds /> : doc === 'terms' ? <Terms /> : doc === 'privacy' ? <Privacy /> : null}
    </div>
  );
}
