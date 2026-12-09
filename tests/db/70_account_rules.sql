-- Ken's compliance quick wins (8 Dec 2026): over 18s only, named tickets, suspension, per-account limit, no address.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000007a1', 'adult@rules.test', '{"first_name":"Ada","last_name":"Adult","over_18":true}'),
  ('00000000-0000-0000-0000-0000000007a2', 'unconfirmed@rules.test', '{"first_name":"Uma","last_name":"Unsure"}'),
  ('00000000-0000-0000-0000-0000000007a3', 'noname@rules.test', '{"over_18":true}'),
  ('00000000-0000-0000-0000-0000000007a4', 'reseller@rules.test', '{"first_name":"Rex","last_name":"Reseller","over_18":true}');
insert into public.venues (id, slug, name, city) values
  ('10000000-0000-0000-0000-0000000007a1', 'rules-venue', 'Rules Hall', 'Bristol');
insert into public.events (id, slug, venue_id, title, starts_at, doors_at, status, max_tickets_per_account) values
  ('20000000-0000-0000-0000-0000000007a1', 'rules-night', '10000000-0000-0000-0000-0000000007a1', 'Rules Night',
   now() + interval '10 days', now() + interval '10 days' - interval '1 hour', 'on_sale', 4);
insert into public.ticket_types (id, event_id, name, price_pence, fee_pence, capacity) values
  ('30000000-0000-0000-0000-0000000007a1', '20000000-0000-0000-0000-0000000007a1', 'Guest list', 0, 0, 50);

create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
declare failed boolean := false; msg text;
begin
  begin execute sql; exception when others then failed := true; msg := sqlerrm; end;
  if not failed then raise exception 'expected % but the statement succeeded: %', code, sql; end if;
  if msg not like '%' || code || '%' then raise exception 'expected %, got: %', code, msg; end if;
end $$;

-- 1. Over 18s: the sign-up tick is recorded; without it, no booking. No date of birth or address is stored.
do $$ begin
  assert (select adult_confirmed_at is not null from public.profiles where email = 'adult@rules.test'), 'tick recorded';
  assert (select adult_confirmed_at is null from public.profiles where email = 'unconfirmed@rules.test'), 'no tick, no confirmation';
  assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
                     and column_name ~ '(birth|dob|postcode|address)'), 'profiles hold no date of birth or address';
end $$;
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000007a2', '30000000-0000-0000-0000-0000000007a1', 1) $q$, 'DS_AGE_UNCONFIRMED');

-- 2. Named tickets: an account without a first and last name cannot book; tickets carry the holder's name.
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000007a3', '30000000-0000-0000-0000-0000000007a1', 1) $q$, 'DS_NAME_REQUIRED');
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000007a1', '30000000-0000-0000-0000-0000000007a1', 3);
  o := public.fulfil_free_order(o.id);
  assert o.status = 'paid', 'free order completed';
  assert (select count(*) from public.tickets where order_id = o.id and holder_first_name = 'Ada' and holder_last_name = 'Adult') = 3, 'every ticket named';
end $$;

-- 3. Per-account limit (4 on this event): 3 held, so 2 more is refused across orders, 1 more is fine.
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000007a1', '30000000-0000-0000-0000-0000000007a1', 2) $q$, 'DS_ACCOUNT_LIMIT');
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000007a1', '30000000-0000-0000-0000-0000000007a1', 1);
  o := public.fulfil_free_order(o.id);
  assert (select count(*) from public.tickets where user_id = '00000000-0000-0000-0000-0000000007a1' and status = 'valid') = 4, 'up to the limit';
end $$;
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000007a1', '30000000-0000-0000-0000-0000000007a1', 1) $q$, 'DS_ACCOUNT_LIMIT');
-- A refunded (revoked) ticket no longer counts.
update public.tickets set status = 'revoked', revoked_at = now(), revoked_reason = 'test'
 where id = (select id from public.tickets where user_id = '00000000-0000-0000-0000-0000000007a1' limit 1);
do $$ declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000007a1', '30000000-0000-0000-0000-0000000007a1', 1);
  perform public.release_reservation(o.reservation_id, 'cancelled');
end $$;
select pg_temp.expect_error($q$ update public.events set max_tickets_per_account = 0 where id = '20000000-0000-0000-0000-0000000007a1' $q$, 'events_max_tickets_per_account');

-- 4. Suspension: needs a reason; a suspended account cannot book; reinstating lets it book again.
select pg_temp.expect_error($q$ update public.profiles set suspended_at = now() where email = 'reseller@rules.test' $q$, 'profiles_suspension_reason');
update public.profiles set suspended_at = now(), suspended_reason = 'Resold tickets on a marketplace' where email = 'reseller@rules.test';
select pg_temp.expect_error($q$ select public.create_reservation('00000000-0000-0000-0000-0000000007a4', '30000000-0000-0000-0000-0000000007a1', 1) $q$, 'DS_ACCOUNT_SUSPENDED');
update public.profiles set suspended_at = null, suspended_reason = null where email = 'reseller@rules.test';
do $$ declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-0000000007a4', '30000000-0000-0000-0000-0000000007a1', 1);
  assert o.id is not null, 'reinstated account can book';
end $$;

-- 5. Customers cannot confirm their own age, lift a suspension or set an address by writing to their profile.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000007a2', false);
select pg_temp.expect_error($q$ update public.profiles set adult_confirmed_at = now() where id = auth.uid() $q$, 'permission denied');
select pg_temp.expect_error($q$ update public.profiles set suspended_at = null where id = auth.uid() $q$, 'permission denied');
reset role;
\echo 'account rules ok'
