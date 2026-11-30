-- STAGING ONLY. Free "Door test" tickets so Ken can test door scanning before Stripe is connected.
-- Adds one £0 ticket type (2 per order, 10 per show) to every upcoming show on staging.
-- A £0 order skips Stripe, issues the door passes at once and sends the order email (PR #21).
-- Safe to run more than once. Never run this on the live database.
insert into public.ticket_types (event_id, name, price_pence, fee_pence, capacity, max_per_order, sort_order, active)
select e.id, 'Door test (free)', 0, 0, 10, 2, -1, true
from public.events e
where e.doors_at > now()
  and e.status in ('on_sale', 'sold_out')
  and not exists (select 1 from public.ticket_types t where t.event_id = e.id and t.name = 'Door test (free)');

-- A show marked sold out (e.g. the East 17 Tramshed sample) would refuse every order, so reopen
-- sample shows that only have their free door-test tickets left to sell.
update public.events set status = 'on_sale'
where status = 'sold_out' and doors_at > now() and slug like 'sample-%';

-- To take them off again after testing:
--   update public.ticket_types set active = false where name = 'Door test (free)';
select e.title, e.doors_at, v.name as venue, t.capacity - t.sold - t.held as free_tests_left
from public.ticket_types t join public.events e on e.id = t.event_id join public.venues v on v.id = e.venue_id
where t.name = 'Door test (free)' and t.active order by e.doors_at;
