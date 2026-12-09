-- Ticket-only checkout rules (30 Nov 2026): Stripe session checks, free tickets, passes on payment.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000006a1', 'buyer@checkout.test', '{"first_name":"Bea","last_name":"Buyer","over_18":true}'),
  ('00000000-0000-0000-0000-0000000006a2', 'other@checkout.test', '{"first_name":"Otto","last_name":"Other","over_18":true}');
insert into public.venues (id, slug, name, city) values
  ('10000000-0000-0000-0000-0000000006a1', 'checkout-test-venue', 'Checkout Hall', 'Bristol');
insert into public.events (id, slug, venue_id, title, starts_at, doors_at, status) values
  ('20000000-0000-0000-0000-0000000006a1', 'checkout-paid', '10000000-0000-0000-0000-0000000006a1', 'Paid Night', now() + interval '10 days', now() + interval '10 days' - interval '1 hour', 'on_sale'),
  ('20000000-0000-0000-0000-0000000006a2', 'checkout-free', '10000000-0000-0000-0000-0000000006a1', 'Free Night', now() + interval '11 days', now() + interval '11 days' - interval '1 hour', 'on_sale');
insert into public.ticket_types (id, event_id, name, price_pence, fee_pence, capacity) values
  ('30000000-0000-0000-0000-0000000006a1', '20000000-0000-0000-0000-0000000006a1', 'GA', 1500, 150, 20),
  ('30000000-0000-0000-0000-0000000006a2', '20000000-0000-0000-0000-0000000006a2', 'Guest list', 0, 0, 20);
insert into public.partners (id, name, status, approved_at) values
  ('40000000-0000-0000-0000-0000000006a1', 'Checkout Partner', 'approved', now());
insert into public.affiliate_links (id, partner_id, event_id, code) values
  ('50000000-0000-0000-0000-0000000006a1', '40000000-0000-0000-0000-0000000006a1', '20000000-0000-0000-0000-0000000006a1', 'CHECKOUT-PAID');

create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
declare failed boolean := false; msg text;
begin
  begin execute sql; exception when others then failed := true; msg := sqlerrm; end;
  if not failed then raise exception 'expected % but the statement succeeded: %', code, sql; end if;
  if msg not like '%' || code || '%' then raise exception 'expected %, got: %', code, msg; end if;
end $$;

-- 1. Server-only
do $$ begin
  assert not has_function_privilege('authenticated', 'public.fulfil_paid_checkout(uuid, text, text, int, text)', 'execute'), 'paid checkout is server-only';
  assert not has_function_privilege('anon', 'public.fulfil_paid_checkout(uuid, text, text, int, text)', 'execute'), 'paid checkout is server-only (anon)';
  assert not has_function_privilege('authenticated', 'public.fulfil_free_order(uuid)', 'execute'), 'free orders are server-only';
  assert has_function_privilege('service_role', 'public.fulfil_paid_checkout(uuid, text, text, int, text)', 'execute'), 'server completes paid orders';
  assert has_function_privilege('service_role', 'public.fulfil_free_order(uuid)', 'execute'), 'server completes free orders';
end $$;

-- 2. Happy path: the order's own session, in GBP, exact amount -> paid, passes issued with codes at once,
--    partner link kept on the order. A duplicate webhook changes nothing.
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000006a1', '30000000-0000-0000-0000-0000000006a1', 2, 'CHECKOUT-PAID');
  update public.orders set stripe_checkout_session_id = 'cs_test_ok' where id = o.id;
  o := public.fulfil_paid_checkout(o.id, 'cs_test_ok', 'pi_test_ok', 3300, 'gbp');
  assert o.status = 'paid', 'paid';
  assert o.affiliate_link_id = '50000000-0000-0000-0000-0000000006a1', 'partner link kept on the paid order';
  assert (select count(*) from public.tickets t join public.ticket_barcodes b on b.ticket_id = t.id where t.order_id = o.id and t.status = 'valid') = 2, 'two passes with codes';
  o := public.fulfil_paid_checkout(o.id, 'cs_test_ok', 'pi_test_ok', 3300, 'gbp');
  assert (select count(*) from public.tickets where order_id = o.id) = 2, 'duplicate webhook issues nothing more';
  assert (select tickets_sold from public.affiliate_link_stats where code = 'CHECKOUT-PAID') = 2, 'partner sale counted';
end $$;

-- 3. The buyer sees the codes straight away (door passes on purchase).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000006a1', false);
do $$ begin
  assert (select count(*) from public.my_tickets where event_slug = 'checkout-paid' and barcode is not null) = 2, 'codes visible to the buyer on payment';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000006a2', false);
do $$ begin
  assert (select count(*) from public.my_tickets where event_slug = 'checkout-paid') = 0, 'nobody else sees them';
end $$;
reset role;

-- 4. Someone else's (or a stale) checkout page cannot complete this order: exception, no tickets.
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006a1', 1);
  update public.orders set stripe_checkout_session_id = 'cs_test_mine' where id = o.id;
  o := public.fulfil_paid_checkout(o.id, 'cs_test_not_mine', 'pi_test_x', 1650, 'gbp');
  assert o.status = 'exception', 'session mismatch is an exception';
  assert (select count(*) from public.tickets where order_id = o.id) = 0, 'no tickets on session mismatch';
  perform public.release_reservation(o.reservation_id, 'cancelled');
end $$;

-- 5. Wrong currency or wrong amount: exception, no tickets.
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006a1', 1);
  o := public.fulfil_paid_checkout(o.id, 'cs_test_eur', 'pi_test_eur', 1650, 'eur');
  assert o.status = 'exception', 'currency mismatch is an exception';
  assert o.stripe_checkout_session_id = 'cs_test_eur', 'session adopted when the event beats the write';
  assert (select count(*) from public.tickets where order_id = o.id) = 0, 'no tickets on currency mismatch';
  perform public.release_reservation(o.reservation_id, 'cancelled');

  o := public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006a1', 1);
  o := public.fulfil_paid_checkout(o.id, 'cs_test_cheap', 'pi_test_cheap', 1, 'GBP');
  assert o.status = 'exception', 'amount mismatch is an exception';
  perform public.release_reservation(o.reservation_id, 'cancelled');
end $$;
select pg_temp.expect_error($q$ select public.fulfil_paid_checkout(gen_random_uuid(), '', null, 0, 'gbp') $q$, 'DS_BAD_SESSION');

-- 6. Free tickets complete without Stripe; a paid order can never be completed as free.
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006a2', 2);
  assert o.total_pence = 0, 'free order';
  o := public.fulfil_free_order(o.id);
  assert o.status = 'paid', 'free order completed';
  assert o.stripe_payment_intent_id is null, 'no Stripe payment on a free order';
  assert (select count(*) from public.tickets t join public.ticket_barcodes b on b.ticket_id = t.id where t.order_id = o.id) = 2, 'free passes issued with codes';
  assert (select sold from public.ticket_types where id = '30000000-0000-0000-0000-0000000006a2') = 2, 'free stock counted as sold';
  o := public.fulfil_free_order(o.id);
  assert (select count(*) from public.tickets where order_id = o.id) = 2, 'repeat call issues nothing more';
end $$;
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006a1', 1);
  perform pg_temp.expect_error(format('select public.fulfil_free_order(%L)', o.id), 'DS_NOT_FREE');
  assert (select status from public.orders where id = o.id) = 'pending_payment', 'paid order untouched';
  perform public.release_reservation(o.reservation_id, 'cancelled');
end $$;

-- 7. Free tickets still obey the hold cap: at most 3 events held at once per account.
insert into public.events (id, slug, venue_id, title, starts_at, doors_at, status)
select ('20000000-0000-0000-0000-0000000006b' || g)::uuid, 'checkout-cap-' || g, '10000000-0000-0000-0000-0000000006a1', 'Cap ' || g,
       now() + interval '12 days', now() + interval '12 days' - interval '1 hour', 'on_sale'
from generate_series(1, 4) g;
insert into public.ticket_types (id, event_id, name, price_pence, fee_pence, capacity)
select ('30000000-0000-0000-0000-0000000006b' || g)::uuid, ('20000000-0000-0000-0000-0000000006b' || g)::uuid, 'Free', 0, 0, 10
from generate_series(1, 4) g;
do $$ begin
  perform public.create_reservation('00000000-0000-0000-0000-0000000006a2', ('30000000-0000-0000-0000-0000000006b' || g)::uuid, 1) from generate_series(1, 3) g;
end $$;
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000006a2', '30000000-0000-0000-0000-0000000006b4', 1) $q$, 'DS_HOLD_LIMIT');
