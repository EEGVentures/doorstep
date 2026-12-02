"""
Staging sample events from See Tickets listings (Nathan, 25 Nov 2026): 20+ real shows per Doorstep city, so the
app looks full when shown to staff. Listings were collected by hand from seetickets.com (in Nathan's browser) into
scripts/sample-events/seetickets/<city>.txt, one show per line:
  category~title~start (UTC)~venue~address~town~postcode~lat~lng~image path~face value (GBP)~sold out (0/1)
Posters are See Tickets' 300px images, saved to public/sample/st/ by scripts/sample-events/fetch-posters.py.

Writes supabase/sample-events.sql (staging only) and src/demo-listings.json (the preview build).
Doorstep prices, allocations, sales and flags are DUMMY numbers. Run: python3 scripts/sample-events/seetickets.py
"""
import glob, hashlib, json, os, re, sys, zlib
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
q = lambda s: "'" + str(s).replace("'", "''") + "'"
slugify = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
def tidy(s):
    s = re.sub(r'\s+', ' ', s).strip()
    return s.title() if s.isupper() and len(s) > 4 else s

rows = []
ONLY = [a.lower() for a in sys.argv[1:]]  # e.g. `seetickets.py bristol cardiff` for the meeting preview; no args = every file
def when(s):
    d = datetime.fromisoformat(s.replace('Z', '+00:00'))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)  # some files list UTC without a Z
for f in sorted(glob.glob(os.path.join(ROOT, 'scripts/sample-events/seetickets/*.txt'))):
    if ONLY and os.path.basename(f)[:-4] not in ONLY: continue
    for line in open(f, encoding='utf-8'):
        if not line.strip(): continue
        cat, title, start, venue, addr, town, pc, lat, lng, img, face, sold = line.rstrip('\n').split('~')
        rows.append(dict(cat=cat, title=tidy(title), start=when(start), venue=tidy(venue),
                         addr=tidy(addr), town=town.strip() or os.path.basename(f)[:-4].title(), pc=pc.strip().upper(),
                         lat=float(lat), lng=float(lng), img=img, face=float(face or 0), sold=sold == '1', file=os.path.basename(f)[:-4]))

venues, events, tts, demo, full = {}, [], [], [], []
for i, r in enumerate(rows, 1):
    vk = slugify(f"{r['venue']}-{r['town']}")
    if vk not in venues: venues[vk] = (f'5a000000-0000-4000-8000-{len(venues)+1:012d}', r)
    h = zlib.crc32(f"{r['title']}{r['start']}".encode())  # stable per show, so flags don't shuffle on regenerate
    face = round(r['face'] * 100) if r['face'] >= 5 else 2500
    price = max(500, round(face * 0.55 / 50) * 50)
    fee = 150 if price < 2500 else 200
    cap = 40
    roll = h % 100
    sold = cap if r['sold'] else (34 if roll < 12 else 26 if roll < 30 else 8 + h % 12)  # last few / selling fast / quiet
    listed_days = 2 if 30 <= roll < 48 else 21  # some went up this week, so they show "New"
    eid = f'5b000000-0000-4000-8000-{i:012d}'
    slug = 'sample-' + slugify(f"{r['title']}-{r['town']}-{r['start']:%Y-%m-%d}")[:80]
    image = f"/sample/st/{hashlib.md5(r['img'].encode()).hexdigest()[:12]}.jpg"
    status = 'sold_out' if r['sold'] else 'on_sale'
    st = r['start'].strftime('%Y-%m-%d %H:%M:%S+00')
    desc = f"{r['cat']} at {r['venue']}, {r['town']}. Sample listing for the staging site, taken from See Tickets; not on sale here."
    events.append(f"  ('{eid}', {q(slug)}, '{venues[vk][0]}', {q(r['title'])}, {q(desc)}, {q(image)}, {q(r['cat'])}, 'See Tickets sample', '{st}', '{st}'::timestamptz - interval '1 hour', '{status}', now() - interval '{listed_days} days')")
    tts.append(f"  ('5c000000-0000-4000-8000-{i:012d}', '{eid}', 'General admission', {price}, {fee}, {face}, {cap}, {sold}, 0)")
    left = cap - sold
    flag = None if r['sold'] else 'last_few' if left <= 10 else 'selling_fast' if sold * 10 >= cap * 6 else 'new' if listed_days < 7 else None
    demo.append(dict(id=f'e{i}', slug=slug, title=r['title'], image_url=image.lstrip('/'), category=r['cat'], starts_at=r['start'].isoformat(),
                     doors_at=(r['start'] - timedelta(hours=1)).isoformat(), status=status, venue_name=r['venue'], venue_city=r['town'],
                     venue_address=r['addr'], venue_postcode=r['pc'], timezone='Europe/London', from_price_pence=price + fee, price_pence=price, fee_pence=fee, face_value_pence=face,
                     tickets_left=left, venue_lat=r['lat'], venue_lng=r['lng'], flag=flag))
    full.append(dict(event_id=eid, venue_id=venues[vk][0], slug=slug, title=r['title'], category=r['cat'], description=desc,
                     starts_at=r['start'].isoformat(), doors_at=(r['start'] - timedelta(hours=1)).isoformat(), status=status, listed_days_ago=listed_days,
                     venue_name=r['venue'], venue_town=r['town'], doorstep_city=None, venue_address=r['addr'], venue_postcode=r['pc'],
                     venue_lat=r['lat'], venue_lng=r['lng'], image_url=image, image_source=f"https://c.ststat.net/content/entimg/{r['img']}",
                     ticket_type_id=f'5c000000-0000-4000-8000-{i:012d}', ticket_name='General admission', price_pence=price, fee_pence=fee,
                     face_value_pence=face, capacity=cap, sold=sold, tickets_left=left, flag=flag, source_file=r.get('file')))

sql = ["""-- SAMPLE EVENTS for the staging site only (Nathan, 25 Nov 2026): real shows listed on See Tickets, 20+ per Doorstep city,
-- so the app looks full when shown to staff. Titles, venues, dates and face values are from See Tickets; Doorstep prices,
-- allocations, sales and listing dates are DUMMY numbers chosen so New, Selling fast, Last few and Sold out all show.
-- Posters are in /sample/st/. Safe to run again: it deletes and recreates everything with slug 'sample-%'.
-- Never run on production. Generated by scripts/sample-events/seetickets.py; regenerate rather than edit.
begin;
delete from public.ticket_types where event_id in (select id from public.events where slug like 'sample-%');
delete from public.events where slug like 'sample-%';
delete from public.venues where slug like 'sample-%';

insert into public.venues (id, slug, name, address_line, city, postcode, timezone, capacity, lat, lng) values"""]
sql.append(',\n'.join(f"  ('{vid}', {q('sample-' + k[:70])}, {q(r['venue'])}, {q(r['addr'])}, {q(r['town'])}, {q(r['pc'])}, 'Europe/London', 1000, {r['lat']}, {r['lng']})" for k, (vid, r) in venues.items()) + ';\n')
sql.append('insert into public.events (id, slug, venue_id, title, description, image_url, category, promoter_name, starts_at, doors_at, status, listed_at) values')
sql.append(',\n'.join(events) + ';\n')
sql.append('insert into public.ticket_types (id, event_id, name, price_pence, fee_pence, face_value_pence, capacity, sold, sort_order) values')
sql.append(',\n'.join(tts) + ';\n')
sql.append("commit;\n\nselect venue_city, count(*) from public.event_listings where slug like 'sample-%' group by 1 order by 2 desc;")
open(os.path.join(ROOT, 'supabase/sample-events.sql'), 'w').write('\n'.join(sql) + '\n')
json.dump(demo, open(os.path.join(ROOT, 'src/demo-listings.json'), 'w'), indent=0)
if os.environ.get('FULL_JSON'): json.dump(full, open(os.environ['FULL_JSON'], 'w'), indent=1, ensure_ascii=False)
print(len(rows), 'shows,', len(venues), 'venues')
