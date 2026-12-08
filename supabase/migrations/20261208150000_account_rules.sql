-- Account rules from Ken's compliance quick wins (approved 8 Dec 2026).
--   1. Over 18s only: each account confirms it once (no date of birth is collected).
--   2. Tickets are named: every ticket carries the account holder's first and last name.
--   3. Accounts that resell can be suspended; a suspended account cannot book.
--   4. A per-account limit on tickets for one event, across all of that account's orders.
--   5. No address: the unused home_postcode column goes.

-- 1 and 3. New profile fields. Customers cannot write them (profile updates are column-granted).
alter table public.profiles add column if not exists adult_confirmed_at timestamptz;
alter table public.profiles add column if not exists suspended_at timestamptz;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles drop constraint if exists profiles_suspension_reason;
alter table public.profiles add constraint profiles_suspension_reason
  check (suspended_at is null or length(trim(coalesce(suspended_reason, ''))) >= 3);

-- 5. No home address. Nothing reads or writes it.
alter table public.profiles drop column if exists home_postcode;

-- 4. Tickets per account per event. 6 matches the default per-order limit, so one account
--    cannot get round it by placing a second order. Staff can change it per event.
alter table public.events add column if not exists max_tickets_per_account integer not null default 6;
alter table public.events drop constraint if exists events_max_tickets_per_account;
alter table public.events add constraint events_max_tickets_per_account check (max_tickets_per_account between 1 and 50);

-- The sign-up form sends over_18 = true when the box is ticked; record when.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_first text := nullif(new.raw_user_meta_data ->> 'first_name', '');
begin
  insert into public.profiles (id, email, first_name, last_name, adult_confirmed_at)
  values (
    new.id,
    coalesce(new.email, ''),
    v_first,
    nullif(new.raw_user_meta_data ->> 'last_name', ''),
    case when coalesce((new.raw_user_meta_data ->> 'over_18')::boolean, false) then now() end
  )
  on conflict (id) do nothing;

  if coalesce(new.email, '') <> ''
     and coalesce((new.raw_user_meta_data ->> 'skip_welcome')::boolean, false) = false then
    insert into public.email_outbox (template, to_email, user_id, payload, dedupe_key)
    values ('welcome', new.email, new.id, jsonb_build_object('first_name', coalesce(v_first, 'there')), 'welcome:' || new.id)
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end $$;

-- Checkout: the account must be active, over 18 and named, and stay within the event's limit.
create or replace function public.create_reservation(
  p_user uuid,
  p_ticket_type uuid,
  p_quantity int,
  p_affiliate_code text default null,
  p_hold interval default interval '35 minutes'
) returns public.orders
language plpgsql volatile security definer set search_path = public as $$
declare
  tt public.ticket_types;
  ev public.events;
  prof public.profiles;
  link public.affiliate_links;
  v_route public.purchase_route;
  v_max int;
  v_owned int;
  res public.reservations;
  ord public.orders;
  updated int;
begin
  if p_quantity is null or p_quantity < 1 then
    raise exception 'DS_BAD_QUANTITY';
  end if;

  select * into prof from public.profiles where id = p_user;
  if not found then raise exception 'DS_ACCOUNT_NOT_FOUND'; end if;
  if prof.suspended_at is not null then raise exception 'DS_ACCOUNT_SUSPENDED'; end if;
  if prof.adult_confirmed_at is null then raise exception 'DS_AGE_UNCONFIRMED'; end if;
  if length(trim(coalesce(prof.first_name, ''))) = 0 or length(trim(coalesce(prof.last_name, ''))) = 0 then
    raise exception 'DS_NAME_REQUIRED';
  end if;

  select * into tt from public.ticket_types where id = p_ticket_type;
  if not found or not tt.active then raise exception 'DS_TICKET_TYPE_NOT_FOUND'; end if;
  select * into ev from public.events where id = tt.event_id;
  if ev.status <> 'on_sale' then raise exception 'DS_NOT_ON_SALE'; end if;
  if now() >= coalesce(ev.sales_close_at, ev.starts_at) then raise exception 'DS_SALES_CLOSED'; end if;

  if p_affiliate_code is not null and length(trim(p_affiliate_code)) > 0 then
    link := public.valid_affiliate_link(p_affiliate_code, ev.id);
    if link.id is null then raise exception 'DS_AFFILIATE_INVALID'; end if;
    v_route := 'affiliate';
    v_max := least(tt.max_per_order, link.max_per_order);
  else
    v_route := 'direct';
    v_max := tt.max_per_order;
  end if;

  if p_quantity > v_max then raise exception 'DS_TOO_MANY'; end if;

  -- Per-account limit for the event: valid tickets already held, plus this order.
  -- (Only one hold per account per event can exist, and it is replaced below.)
  select count(*) into v_owned from public.tickets t
   where t.user_id = p_user and t.event_id = ev.id and t.status = 'valid';
  if v_owned + p_quantity > ev.max_tickets_per_account then raise exception 'DS_ACCOUNT_LIMIT'; end if;

  -- One checkout per account per event: a new hold replaces any earlier hold on the same event.
  perform public.release_reservation(r.id, 'cancelled')
  from public.reservations r join public.ticket_types x on x.id = r.ticket_type_id
  where r.user_id = p_user and x.event_id = ev.id and r.status = 'active';

  -- Anti-hoarding (security review, 24 Nov 2026): an account can hold stock for at most 3 events at once.
  if (select count(*) from public.reservations r where r.user_id = p_user and r.status = 'active' and r.expires_at > now()) >= 3 then
    raise exception 'DS_HOLD_LIMIT';
  end if;

  update public.ticket_types
     set held = held + p_quantity
   where id = tt.id and capacity - sold - held >= p_quantity;
  get diagnostics updated = row_count;
  if updated = 0 then raise exception 'DS_SOLD_OUT'; end if;

  insert into public.reservations (user_id, ticket_type_id, quantity, route, affiliate_link_id, expires_at)
  values (p_user, tt.id, p_quantity, v_route, link.id, now() + p_hold)
  returning * into res;

  insert into public.orders (
    ref, user_id, event_id, ticket_type_id, reservation_id, route, affiliate_link_id,
    ticket_type_name, quantity, unit_price_pence, unit_fee_pence,
    subtotal_pence, fee_total_pence, total_pence
  ) values (
    public.generate_order_ref(), p_user, ev.id, tt.id, res.id, v_route, link.id,
    tt.name, p_quantity, tt.price_pence, tt.fee_pence,
    tt.price_pence * p_quantity, tt.fee_pence * p_quantity, (tt.price_pence + tt.fee_pence) * p_quantity
  ) returning * into ord;

  return ord;
end $$;
revoke execute on function public.create_reservation(uuid, uuid, int, text, interval) from public, anon, authenticated;
grant execute on function public.create_reservation(uuid, uuid, int, text, interval) to service_role;
