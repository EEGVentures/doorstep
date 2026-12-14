-- Staff event upload and batch import (Nathan, 14 Dec 2026).
-- Only Doorstep staff add events: there is no partner, promoter or venue back end. One form adds a
-- single event; a templated spreadsheet adds many. Both send the same rows to staff_import_events(),
-- so the rules below apply to every event however it arrives.
--
-- staff_import_events(actor, events, commit)
--   Checks every event and returns one result per event: ok, or the reasons it can't be added.
--   With commit = false (the preview) nothing is kept. With commit = true the events are kept only
--   if every one of them passes: a batch is all or nothing, so a half-imported sheet never happens.
--
-- Rules:
--   * the caller is ops or admin
--   * title, category (fixed list), venue name + city, date, doors and start time are required
--   * date is today or later; doors at or before the start (times are the venue's local time)
--   * not already listed: same title, venue and start time
--   * at least one ticket type, names unique within the event
--   * prices are integer pence; the total is what the customer pays, fees included; fee <= total
--   * tickets available 1 to 100,000; tickets per account 1 to 50 (default 6, Ken 9 Dec 2026);
--     per order is the smaller of that and 20
--   * no "free" wording in any customer-facing text (Ken's CMA advice, 8 Dec 2026)
--   * an unknown venue (by name + city) is created; it needs a postcode
--   * events start as drafts unless the row says On sale; every event is audited

create or replace function public.ds_slugify(p text) returns text
language sql immutable set search_path = public as $$
  select trim(both '-' from regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g'))
$$;

create or replace function public.ds_has_free_wording(p text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p, '') ~* '\mfree\M'
$$;

create or replace function public.staff_import_events(p_actor uuid, p_events jsonb, p_commit boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.app_role;
  v_categories text[] := array['Theatre', 'Music', 'Comedy', 'Ballet & Opera', 'Classical', 'Jazz & Blues',
                               'Club nights', 'Quiz & games', 'Family', 'Talks'];
  v_results jsonb := '[]'::jsonb;
  v_failed int := 0;
  ev jsonb;
  tt jsonb;
  i int;
  v_errors text[];
  v_venue public.venues;
  v_venue_new boolean;
  v_tz text;
  v_date date;
  v_starts timestamptz;
  v_doors timestamptz;
  v_max_acct int;
  v_slug text;
  v_base text;
  v_n int;
  v_event_id uuid;
  v_names text[];
  v_total bigint;
  v_fee bigint;
  v_face bigint;
  v_cap bigint;
  v_title text;
  v_status text;
  v_visibility text;
  v_image text;
begin
  select role into v_role from public.profiles where id = p_actor;
  if v_role is null or v_role not in ('ops', 'admin') then
    raise exception 'DS_FORBIDDEN: only Doorstep staff can add events';
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then
    raise exception 'DS_IMPORT_EMPTY: no events to add';
  end if;
  if jsonb_array_length(p_events) > 500 then
    raise exception 'DS_IMPORT_TOO_MANY: add at most 500 events at a time';
  end if;

  begin  -- everything below is undone at the end unless p_commit and every event passed
    for i in 0 .. jsonb_array_length(p_events) - 1 loop
      ev := p_events -> i;
      v_errors := '{}';
      v_venue := null; v_venue_new := false; v_event_id := null; v_slug := null;
      v_title := btrim(coalesce(ev ->> 'title', ''));
      v_status := coalesce(nullif(ev ->> 'status', ''), 'draft');
      v_visibility := coalesce(nullif(ev ->> 'visibility', ''), 'public');
      v_image := nullif(btrim(coalesce(ev ->> 'image_url', '')), '');

      if length(v_title) < 2 or length(v_title) > 140 then v_errors := array_append(v_errors, 'Event title is needed (2 to 140 characters).'); end if;
      if coalesce(ev ->> 'category', '') <> all (v_categories) then
        v_errors := array_append(v_errors, ('Category must be one of: ' || array_to_string(v_categories, ', ') || '.'));
      end if;
      if v_status not in ('draft', 'on_sale') then v_errors := array_append(v_errors, 'Status must be Draft or On sale.'); end if;
      if v_visibility not in ('public', 'unlisted') then v_errors := array_append(v_errors, 'Visibility must be Public or Unlisted.'); end if;
      if v_image is not null and v_image !~ '^https://' then v_errors := array_append(v_errors, 'Image URL must start with https://.'); end if;
      if length(coalesce(ev ->> 'description', '')) > 4000 then v_errors := array_append(v_errors, 'Description is over 4,000 characters.'); end if;
      if public.ds_has_free_wording(v_title) or public.ds_has_free_wording(ev ->> 'description') or public.ds_has_free_wording(ev ->> 'promoter') then
        v_errors := array_append(v_errors, 'Remove the word "free": show the price as the total, fees included.');
      end if;

      v_max_acct := case when ev ->> 'max_per_account' is null then 6 when ev ->> 'max_per_account' ~ '^\d{1,3}$' then (ev ->> 'max_per_account')::int else -1 end;
      if v_max_acct not between 1 and 50 then v_errors := array_append(v_errors, 'Tickets per account must be 1 to 50.'); end if;

      -- Venue: matched on name and city, otherwise created.
      if btrim(coalesce(ev #>> '{venue,name}', '')) = '' or btrim(coalesce(ev #>> '{venue,city}', '')) = '' then
        v_errors := array_append(v_errors, 'Venue name and city are needed.');
      else
        select * into v_venue from public.venues
          where lower(btrim(name)) = lower(btrim(ev #>> '{venue,name}')) and lower(btrim(city)) = lower(btrim(ev #>> '{venue,city}'))
          order by created_at limit 1;
        if v_venue.id is null then
          if btrim(coalesce(ev #>> '{venue,postcode}', '')) = '' then
            v_errors := array_append(v_errors, ('New venue "' || btrim(ev #>> '{venue,name}') || '": add its postcode, or check the spelling of the venue name and city.'));
          else
            v_venue_new := true;
          end if;
        end if;
      end if;
      v_tz := coalesce(v_venue.timezone, 'Europe/London');

      -- Date and times are the venue's local time.
      begin
        v_date := (ev ->> 'date')::date;
        v_starts := ((ev ->> 'date') || ' ' || (ev ->> 'starts'))::timestamp at time zone v_tz;
        v_doors := ((ev ->> 'date') || ' ' || (ev ->> 'doors'))::timestamp at time zone v_tz;
      exception when others then
        v_date := null; v_starts := null; v_doors := null;
        v_errors := array_append(v_errors, 'Date, doors time and start time are needed (date DD/MM/YYYY, times HH:MM).');
      end;
      if v_date is not null and v_date < (now() at time zone v_tz)::date then v_errors := array_append(v_errors, 'The date is in the past.'); end if;
      if v_doors > v_starts then v_errors := array_append(v_errors, 'Doors must open at or before the start time.'); end if;
      if v_venue.id is not null and v_starts is not null and exists (
        select 1 from public.events e where e.venue_id = v_venue.id and lower(e.title) = lower(v_title) and e.starts_at = v_starts
      ) then
        v_errors := array_append(v_errors, 'Already listed: this event is on Doorstep at this venue and time.');
      end if;

      -- Ticket types.
      if jsonb_typeof(ev -> 'ticket_types') <> 'array' or jsonb_array_length(ev -> 'ticket_types') = 0 then
        v_errors := array_append(v_errors, 'Add at least one ticket type.');
      else
        v_names := '{}';
        for tt in select * from jsonb_array_elements(ev -> 'ticket_types') loop
          if btrim(coalesce(tt ->> 'name', '')) = '' then v_errors := array_append(v_errors, 'Every ticket type needs a name.');
          elsif lower(btrim(tt ->> 'name')) = any (v_names) then v_errors := array_append(v_errors, ('Ticket type "' || btrim(tt ->> 'name') || '" appears twice.'));
          else v_names := v_names || lower(btrim(tt ->> 'name'));
          end if;
          if public.ds_has_free_wording(tt ->> 'name') then
            v_errors := array_append(v_errors, 'Remove the word "free" from the ticket type: show the price as the total, fees included.');
          end if;
          begin
            v_total := (tt ->> 'total_pence')::bigint; v_fee := coalesce((tt ->> 'fee_pence')::bigint, 0);
            v_face := (tt ->> 'face_value_pence')::bigint; v_cap := (tt ->> 'capacity')::bigint;
          exception when others then v_total := null;
          end;
          if v_total is null or v_total < 0 or v_total > 100000 then v_errors := array_append(v_errors, 'Total price must be £0 to £1,000.');
          elsif v_fee < 0 or v_fee > v_total then v_errors := array_append(v_errors, 'Booking fee must be between £0 and the total price.');
          end if;
          if v_face is not null and v_face < 0 then v_errors := array_append(v_errors, 'Face value cannot be negative.'); end if;
          if v_cap is null or v_cap < 1 or v_cap > 100000 then v_errors := array_append(v_errors, 'Tickets available must be 1 to 100,000.'); end if;
        end loop;
      end if;

      -- Passed the checks: write it (kept only on commit).
      if cardinality(v_errors) = 0 then
        begin
          if v_venue_new then
            v_base := public.ds_slugify((ev #>> '{venue,name}') || ' ' || (ev #>> '{venue,city}'));
            v_slug := v_base; v_n := 1;
            while exists (select 1 from public.venues where slug = v_slug) loop v_n := v_n + 1; v_slug := v_base || '-' || v_n; end loop;
            insert into public.venues (slug, name, city, postcode, address_line)
              values (v_slug, btrim(ev #>> '{venue,name}'), btrim(ev #>> '{venue,city}'),
                      upper(btrim(ev #>> '{venue,postcode}')), nullif(btrim(coalesce(ev #>> '{venue,address}', '')), ''))
              returning * into v_venue;
          end if;
          v_base := public.ds_slugify(v_title || ' ' || v_venue.city || ' ' || v_date::text);
          v_slug := v_base; v_n := 1;
          while exists (select 1 from public.events where slug = v_slug) loop v_n := v_n + 1; v_slug := v_base || '-' || v_n; end loop;
          insert into public.events (slug, venue_id, title, description, image_url, promoter_name, category, starts_at, doors_at,
                                     status, visibility, max_tickets_per_account)
            values (v_slug, v_venue.id, v_title, nullif(btrim(coalesce(ev ->> 'description', '')), ''), v_image,
                    nullif(btrim(coalesce(ev ->> 'promoter', '')), ''), ev ->> 'category', v_starts, v_doors,
                    v_status::public.event_status, v_visibility::public.event_visibility, v_max_acct)
            returning id into v_event_id;
          v_n := 0;
          for tt in select * from jsonb_array_elements(ev -> 'ticket_types') loop
            insert into public.ticket_types (event_id, name, price_pence, fee_pence, face_value_pence, capacity, max_per_order, sort_order)
              values (v_event_id, btrim(tt ->> 'name'),
                      ((tt ->> 'total_pence')::int - coalesce((tt ->> 'fee_pence')::int, 0)),
                      coalesce((tt ->> 'fee_pence')::int, 0), (tt ->> 'face_value_pence')::int, (tt ->> 'capacity')::int,
                      least(v_max_acct, 20), v_n);
            v_n := v_n + 1;
          end loop;
          insert into public.audit_events (actor, action, subject_type, subject_id, detail)
            values (p_actor, 'event.import', 'event', v_event_id::text,
                    jsonb_build_object('slug', v_slug, 'status', v_status, 'venue_created', v_venue_new, 'ticket_types', v_n));
        exception when others then
          v_errors := array_append(v_errors, ('Could not be added: ' || sqlerrm));
          v_event_id := null;
        end;
      end if;

      if cardinality(v_errors) > 0 then v_failed := v_failed + 1; end if;
      v_results := v_results || jsonb_build_object(
        'index', i,
        'ok', cardinality(v_errors) = 0,
        'errors', to_jsonb(v_errors),
        'id', case when cardinality(v_errors) = 0 then v_event_id end,
        'slug', case when cardinality(v_errors) = 0 then v_slug end,
        'venue', case when v_venue_new then 'new' when v_venue.id is not null then 'existing' end,
        'venue_name', coalesce(v_venue.name, btrim(ev #>> '{venue,name}')),
        'starts_at', v_starts,
        'doors_at', v_doors
      );
    end loop;

    if not p_commit or v_failed > 0 then
      raise exception 'DS_IMPORT_ROLLBACK';
    end if;
  exception when others then
    if sqlerrm <> 'DS_IMPORT_ROLLBACK' then raise; end if;
    -- Preview, or at least one event failed: nothing is kept. The results (a variable) survive.
    return jsonb_build_object('committed', false, 'failed', v_failed, 'events', v_results);
  end;

  return jsonb_build_object('committed', true, 'failed', 0, 'events', v_results);
end;
$$;

revoke execute on function public.staff_import_events(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.staff_import_events(uuid, jsonb, boolean) to service_role;
grant execute on function public.ds_slugify(text), public.ds_has_free_wording(text) to service_role;
