-- Runs after supabase/sample-events.sql and supabase/door-test-tickets.sql (twice), from scripts/test-db.sh.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000d00e1', 'ken@doortest.test', '{"first_name":"Ken","last_name":"Tester","over_18":true}');
do $$
declare
  tt public.ticket_types;
  o public.orders;
  upcoming int;
begin
  select count(*) into upcoming from public.events where doors_at > now() and status in ('on_sale', 'sold_out');
  assert upcoming > 0, 'sample events include upcoming shows';
  assert (select count(*) from public.ticket_types where name = 'Door test (free)') = upcoming, 'one free door-test type per upcoming show, not doubled by a second run';
  assert not exists (select 1 from public.events where slug like 'sample-%' and status = 'sold_out' and doors_at > now()), 'sold-out samples reopened for door tests';

  select * into tt from public.ticket_types where name = 'Door test (free)' order by created_at limit 1;
  o := public.create_reservation('00000000-0000-0000-0000-0000000d00e1', tt.id, 2);
  assert o.total_pence = 0, 'door test order is free';
  o := public.fulfil_free_order(o.id);
  assert o.status = 'paid', 'door test order completes with no payment';
  assert (select count(*) from public.tickets t join public.ticket_barcodes b on b.ticket_id = t.id where t.order_id = o.id) = 2, 'door passes issued';
end $$;
\echo door test tickets ok
