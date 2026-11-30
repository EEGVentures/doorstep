-- Cancelled events refund 100% of what the customer paid, booking fee included (30 Nov 2026).
-- A refund of the ticket price alone is not a full refund: the order stays part-refunded and the
-- door passes keep working until the fee is refunded too.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
declare failed boolean := false; msg text;
begin
  begin
    execute sql;
  exception when others then
    failed := true; msg := sqlerrm;
  end;
  if not failed then
    raise exception 'expected % but the statement succeeded: %', code, sql;
  end if;
  if msg not like '%' || code || '%' then
    raise exception 'expected %, got: %', code, msg;
  end if;
end $$;
do $$
declare o public.orders;
begin
  o := public.create_reservation('00000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-000000000002', 2);
  assert o.subtotal_pence = 2000 and o.fee_total_pence = 200 and o.total_pence = 2200, 'total is ticket price plus booking fee';
  o := public.fulfil_order(o.id, 'pi_cancel_rule', o.total_pence);
  assert o.status = 'paid', 'paid';

  o := public.record_refund(o.id, o.subtotal_pence, 'Ticket price only', 're_cancel_price');
  assert o.status = 'partially_refunded', 'ticket price alone is not a full refund';
  assert (select count(*) from public.tickets where order_id = o.id and status = 'valid') = 2, 'passes still valid before the fee is refunded';

  o := public.record_refund(o.id, o.total_pence - o.refunded_pence, 'Event cancelled: rule test', 're_cancel_fee');
  assert o.status = 'refunded' and o.refunded_pence = 2200, 'refunded in full, fee included';
  assert (select count(*) from public.tickets where order_id = o.id and status = 'revoked') = 2, 'passes revoked';
  perform pg_temp.expect_error(format($q$ select public.record_refund(%L, 1, 'extra', 're_cancel_extra') $q$, o.id), 'DS_REFUND_TOO_LARGE');
end $$;
\echo 'cancellation refund ok'
