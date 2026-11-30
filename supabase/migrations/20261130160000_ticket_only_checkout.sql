-- Ticket-only checkout (Nathan, 24 Nov 2026 model; built 30 Nov 2026).
-- Buying a ticket is the only payment. These two functions sit between Stripe (or a free order)
-- and fulfil_order(), so the checks live in the database rather than in the webhook code.

-- 1. A paid Stripe Checkout session completes an order only if it is the session we opened for
--    that order, in pounds, for the exact total. Anything else becomes an exception for staff
--    (never tickets). Safe to call more than once.
create or replace function public.fulfil_paid_checkout(
  p_order uuid,
  p_session text,
  p_payment_intent text,
  p_amount_pence int,
  p_currency text
) returns public.orders
language plpgsql volatile security definer set search_path = public as $$
declare
  ord public.orders;
begin
  if p_session is null or length(p_session) = 0 then raise exception 'DS_BAD_SESSION'; end if;
  select * into ord from public.orders where id = p_order for update;
  if not found then raise exception 'DS_ORDER_NOT_FOUND'; end if;
  if ord.status in ('paid', 'refunded', 'partially_refunded', 'exception') then
    return ord; -- already handled
  end if;

  -- The session id is stored when checkout opens. If Stripe's event beats that write, adopt it.
  if ord.stripe_checkout_session_id is null then
    update public.orders set stripe_checkout_session_id = p_session where id = ord.id returning * into ord;
  elsif ord.stripe_checkout_session_id <> p_session then
    update public.orders set status = 'exception', stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
      exception_reason = 'Paid through a checkout page that does not belong to this order. Check in Stripe and refund.'
    where id = ord.id returning * into ord;
    return ord;
  end if;

  if lower(coalesce(p_currency, '')) <> ord.currency then
    update public.orders set status = 'exception', stripe_payment_intent_id = p_payment_intent,
      exception_reason = format('Paid in %s, expected %s. Refund needed.', coalesce(p_currency, 'unknown currency'), ord.currency)
    where id = ord.id returning * into ord;
    return ord;
  end if;

  -- Amount check, stock, tickets and barcodes (door passes show at once) are fulfil_order's job.
  return public.fulfil_order(ord.id, p_payment_intent, p_amount_pence);
end $$;

-- 2. Free tickets (a venue giving seats away still gets a head in the room). Stripe cannot take
--    a £0 payment, so a £0 order is completed straight away by the server, with no Stripe session.
--    Refused for any order that costs money.
create or replace function public.fulfil_free_order(p_order uuid) returns public.orders
language plpgsql volatile security definer set search_path = public as $$
declare
  ord public.orders;
begin
  select * into ord from public.orders where id = p_order for update;
  if not found then raise exception 'DS_ORDER_NOT_FOUND'; end if;
  if ord.total_pence <> 0 then raise exception 'DS_NOT_FREE'; end if;
  if ord.status <> 'pending_payment' then return ord; end if;
  return public.fulfil_order(ord.id, null, 0);
end $$;

revoke execute on function public.fulfil_paid_checkout(uuid, text, text, int, text) from public, anon, authenticated;
revoke execute on function public.fulfil_free_order(uuid) from public, anon, authenticated;
grant execute on function public.fulfil_paid_checkout(uuid, text, text, int, text) to service_role;
grant execute on function public.fulfil_free_order(uuid) to service_role;
