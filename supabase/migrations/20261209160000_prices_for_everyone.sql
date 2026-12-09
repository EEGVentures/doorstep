-- Prices for everyone, from the first screen (Ken and Nathan, 9 Dec 2026). Replaces the 24 Nov
-- "signed-in only" rule. Every price shown is the total, fees included (DMCCA headline price rules).
create or replace function public.prices_public() returns boolean language sql immutable as $$ select true $$;
grant select (price_pence, fee_pence, face_value_pence) on public.ticket_types to anon;
