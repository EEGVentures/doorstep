-- Runs after supabase/sample-bristol-cardiff.sql (twice), from scripts/test-db.sh.
do $$
begin
  assert (select count(*) from public.events where slug like 'sample-st-%') = 63, '63 See Tickets shows';
  assert (select count(*) from public.events where slug like 'sample-st-%' and starts_at < '2026-12-03 12:00+00') = 0, 'every show still ahead on 3 Dec';
  assert (select count(distinct v.city) from public.events e join public.venues v on v.id = e.venue_id where e.slug like 'sample-st-%') = 2, 'Bristol and Cardiff only';
  assert (select count(*) from public.ticket_types where name = 'Door test (free)' and active) = 1, 'one free door-test ticket type left on';
  assert (select e.title from public.ticket_types t join public.events e on e.id = t.event_id where t.name = 'Door test (free)' and t.active) = 'Retro Electro', 'on the Globe show';
  assert (select doors_at from public.events where slug = 'sample-st-retro-electro-cardiff-2026-12-04') = '2026-12-04 18:30+00', 'Globe show keeps its real date';
end $$;
\echo bristol and cardiff samples ok
