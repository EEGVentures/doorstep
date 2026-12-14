-- Staff event upload and batch import (Nathan, 14 Dec 2026): staff only, preview keeps nothing,
-- a batch is all or nothing, fixed categories, totals with fees included, no "free" wording.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000008a1', 'ops@import.test', '{"first_name":"Olly","last_name":"Ops"}'),
  ('00000000-0000-0000-0000-0000000008a2', 'customer@import.test', '{"first_name":"Cat","last_name":"Customer"}'),
  ('00000000-0000-0000-0000-0000000008a3', 'promoter@import.test', '{"first_name":"Pat","last_name":"Promoter"}');
update public.profiles set role = 'ops' where id = '00000000-0000-0000-0000-0000000008a1';
update public.profiles set role = 'promoter' where id = '00000000-0000-0000-0000-0000000008a3';
insert into public.venues (id, slug, name, city, postcode) values
  ('10000000-0000-0000-0000-0000000008a1', 'import-hall-bristol', 'Import Hall', 'Bristol', 'BS1 1AA');

create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
declare failed boolean := false; msg text;
begin
  begin execute sql; exception when others then failed := true; msg := sqlerrm; end;
  if not failed then raise exception 'expected % but the statement succeeded: %', code, sql; end if;
  if msg not like '%' || code || '%' then raise exception 'expected %, got: %', code, msg; end if;
end $$;

-- A good event at a known venue, with two ticket types; and a good event at a new venue.
create temp table batch as select jsonb_build_array(
  jsonb_build_object('title', 'Import Comedy Night', 'category', 'Comedy',
    'venue', jsonb_build_object('name', 'import hall', 'city', 'BRISTOL'),
    'date', to_char(current_date + 30, 'YYYY-MM-DD'), 'doors', '19:00', 'starts', '19:30',
    'promoter', 'Ernest Promotions', 'max_per_account', 8,
    'ticket_types', jsonb_build_array(
      jsonb_build_object('name', 'Standard', 'total_pence', 1250, 'fee_pence', 150, 'capacity', 40),
      jsonb_build_object('name', 'Front row', 'total_pence', 2000, 'fee_pence', 200, 'face_value_pence', 3500, 'capacity', 10))),
  jsonb_build_object('title', 'Import Quiz', 'category', 'Quiz & games',
    'venue', jsonb_build_object('name', 'The New Room', 'city', 'Cardiff', 'postcode', 'cf10 1aa', 'address', '1 Test St'),
    'date', to_char(current_date + 40, 'YYYY-MM-DD'), 'doors', '18:30', 'starts', '19:00', 'status', 'on_sale',
    'ticket_types', jsonb_build_array(jsonb_build_object('name', 'Team member', 'total_pence', 500, 'capacity', 60)))
) as j;

-- 1. Only ops and admin: customers and promoters (partners) are refused.
select pg_temp.expect_error($q$ select public.staff_import_events('00000000-0000-0000-0000-0000000008a2', (select j from batch), false) $q$, 'DS_FORBIDDEN');
select pg_temp.expect_error($q$ select public.staff_import_events('00000000-0000-0000-0000-0000000008a3', (select j from batch), false) $q$, 'DS_FORBIDDEN');

-- 2. The API roles cannot call it directly; only the server (service role) can.
do $$ begin
  assert not has_function_privilege('anon', 'public.staff_import_events(uuid, jsonb, boolean)', 'execute'), 'anon cannot import';
  assert not has_function_privilege('authenticated', 'public.staff_import_events(uuid, jsonb, boolean)', 'execute'), 'signed-in users cannot import';
  assert has_function_privilege('service_role', 'public.staff_import_events(uuid, jsonb, boolean)', 'execute'), 'server can import';
end $$;

-- 3. Preview: both pass, nothing is kept.
do $$
declare r jsonb;
begin
  r := public.staff_import_events('00000000-0000-0000-0000-0000000008a1', (select j from batch), false);
  assert r ->> 'committed' = 'false' and (r ->> 'failed')::int = 0, 'preview passes: ' || r::text;
  assert r #>> '{events,0,venue}' = 'existing' and r #>> '{events,1,venue}' = 'new', 'venue matched by name + city, ignoring case';
  assert not exists (select 1 from public.events where title like 'Import %'), 'preview keeps no events';
  assert not exists (select 1 from public.venues where name = 'The New Room'), 'preview keeps no venues';
  assert not exists (select 1 from public.audit_events where action = 'event.import'), 'preview audits nothing';
end $$;

-- 4. One bad event in a batch: nothing is kept, and the bad one says why.
do $$
declare r jsonb; bad jsonb;
begin
  bad := (select j from batch) || jsonb_build_array(jsonb_build_object('title', 'Free Bingo', 'category', 'Bingo',
    'venue', jsonb_build_object('name', 'Nowhere Hall', 'city', 'Bath'),
    'date', '2020-01-01', 'doors', '20:00', 'starts', '19:00', 'max_per_account', 80,
    'ticket_types', jsonb_build_array(
      jsonb_build_object('name', 'Free entry', 'total_pence', 500, 'fee_pence', 600, 'capacity', 0),
      jsonb_build_object('name', 'free entry', 'total_pence', -1, 'capacity', 5))));
  r := public.staff_import_events('00000000-0000-0000-0000-0000000008a1', bad, true);
  assert r ->> 'committed' = 'false' and (r ->> 'failed')::int = 1, 'one failure blocks the batch: ' || r::text;
  assert (r #>> '{events,0,ok}')::boolean and (r #>> '{events,1,ok}')::boolean, 'the good ones still report ok';
  assert not exists (select 1 from public.events where title like 'Import %'), 'nothing kept from a failed batch';
  assert (r #> '{events,2,errors}')::text like '%Category must be one of%', 'category list enforced';
  assert (r #> '{events,2,errors}')::text like '%word \\"free\\"%', 'no free wording';
  assert (r #> '{events,2,errors}')::text like '%add its postcode%', 'unknown venue needs a postcode';
  assert (r #> '{events,2,errors}')::text like '%in the past%', 'no past dates';
  assert (r #> '{events,2,errors}')::text like '%Doors must open%', 'doors before start';
  assert (r #> '{events,2,errors}')::text like '%per account must be 1 to 50%', 'per-account limit range';
  assert (r #> '{events,2,errors}')::text like '%Booking fee must be%', 'fee within the total';
  assert (r #> '{events,2,errors}')::text like '%Tickets available must be%', 'capacity at least 1';
  assert (r #> '{events,2,errors}')::text like '%appears twice%', 'ticket type names unique';
  assert (r #> '{events,2,errors}')::text like '%Total price must be%', 'no negative prices';
end $$;

-- 5. Commit: events, ticket types, a new venue and audit rows; draft unless the row says On sale.
do $$
declare r jsonb; e public.events; t public.ticket_types;
begin
  r := public.staff_import_events('00000000-0000-0000-0000-0000000008a1', (select j from batch), true);
  assert r ->> 'committed' = 'true', 'batch kept: ' || r::text;
  select * into e from public.events where title = 'Import Comedy Night';
  assert e.status = 'draft' and e.category = 'Comedy' and e.max_tickets_per_account = 8, 'draft by default, limits kept';
  assert e.venue_id = '10000000-0000-0000-0000-0000000008a1', 'existing venue used';
  assert to_char(e.starts_at at time zone 'Europe/London', 'HH24:MI') = '19:30'
     and to_char(e.doors_at at time zone 'Europe/London', 'HH24:MI') = '19:00', 'times are UK local time';
  assert e.slug = 'import-comedy-night-bristol-' || to_char(current_date + 30, 'YYYY-MM-DD'), 'readable slug: ' || e.slug;
  select * into t from public.ticket_types where event_id = e.id and name = 'Standard';
  assert t.price_pence = 1100 and t.fee_pence = 150 and t.price_pence + t.fee_pence = 1250, 'total is what the customer pays';
  assert t.max_per_order = 8 and t.sort_order = 0, 'per order follows the per-account limit';
  assert (select face_value_pence from public.ticket_types where event_id = e.id and name = 'Front row') = 3500, 'face value kept';
  assert (select status from public.events where title = 'Import Quiz') = 'on_sale', 'On sale when asked';
  assert (select postcode from public.venues where name = 'The New Room') = 'CF10 1AA', 'new venue created with its postcode';
  assert (select count(*) from public.audit_events where action = 'event.import' and actor = '00000000-0000-0000-0000-0000000008a1') = 2, 'each event audited';
end $$;

-- 6. Re-importing the same sheet is caught as already listed, and changes nothing.
do $$
declare r jsonb;
begin
  r := public.staff_import_events('00000000-0000-0000-0000-0000000008a1', (select j from batch), true);
  assert r ->> 'committed' = 'false' and (r ->> 'failed')::int = 2, 'duplicates refused';
  assert (r #> '{events,0,errors}')::text like '%Already listed%', 'says why';
  assert (select count(*) from public.events where title like 'Import %') = 2, 'no doubles';
end $$;

-- 7. Family block bookings: per account 30 gives per order 20 (the ticket_types maximum).
do $$
declare r jsonb;
begin
  r := public.staff_import_events('00000000-0000-0000-0000-0000000008a1', jsonb_build_array(jsonb_build_object(
    'title', 'Import Ice Show', 'category', 'Family', 'venue', jsonb_build_object('name', 'Import Hall', 'city', 'Bristol'),
    'date', to_char(current_date + 50, 'YYYY-MM-DD'), 'doors', '13:00', 'starts', '14:00', 'max_per_account', 30,
    'ticket_types', jsonb_build_array(jsonb_build_object('name', 'Family', 'total_pence', 0, 'capacity', 100)))), true);
  assert r ->> 'committed' = 'true', r::text;
  assert (select max_per_order from public.ticket_types t join public.events e on e.id = t.event_id where e.title = 'Import Ice Show') = 20, 'capped at 20';
end $$;
