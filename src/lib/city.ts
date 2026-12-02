import { useEffect, useMemo, useState } from 'react';

/**
 * City tabs (Nathan, 4 Nov 2026). Events are grouped by their venue's city. The first visit opens on the city
 * nearest the visitor's connection (/api/geo, city-level IP lookup at Vercel's edge); a tab the visitor picks is
 * remembered on this device and always wins. No postcode, no location prompt.
 *
 * Staging (Nathan, 24 Nov 2026): "all events in all cities". The list starts with an "every city" option and opens
 * on it, without guessing from the connection. Set GUESS_FROM_CONNECTION back to true to open on the nearest city.
 */
export const ALL = 'every city';
const GUESS_FROM_CONNECTION = false;
/** The clickable preview (Bristol and Cardiff only, company meeting 3 Dec 2026) opens on Bristol. */
const DEMO_DEFAULT = import.meta.env.VITE_DEMO === '1' ? 'Bristol' : null;
const KEY = 'ds_city_v2'; // new key so devices that saved a city before 24 Nov open on every city
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (c: string) => { try { localStorage.setItem(KEY, c); } catch { /* private mode */ } };

type Place = { venue_city: string; venue_lat?: number | null; venue_lng?: number | null };

const dist = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = (d: number) => (d * Math.PI) / 180, dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  return Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
};

/**
 * Doorstep cities (Nathan, 24 Nov 2026). Each takes every venue within 30km of its centre, so Salford sits under
 * Manchester and Hove under Brighton. A venue in reach of two goes to the nearer. A venue outside all of them keeps
 * its own town as its city.
 */
export const HUBS = [
  { name: 'London', lat: 51.5074, lng: -0.1278 },
  { name: 'Manchester', lat: 53.4808, lng: -2.2426 },
  { name: 'Birmingham', lat: 52.4862, lng: -1.8904 },
  { name: 'Glasgow', lat: 55.8642, lng: -4.2518 },
  { name: 'Liverpool', lat: 53.4084, lng: -2.9916 },
  { name: 'Bristol', lat: 51.4545, lng: -2.5879 },
  { name: 'Cardiff', lat: 51.4816, lng: -3.1791 },
  { name: 'Brighton', lat: 50.8225, lng: -0.1372 },
] as const;
export const HUB_RADIUS_KM = 30;
const km = (aLat: number, aLng: number, bLat: number, bLng: number) => 2 * 6371 * Math.asin(Math.sqrt(dist(aLat, aLng, bLat, bLng)));

/** The Doorstep city a listing belongs to: the nearest hub within 30km, else the venue's own town. */
export function cityOf(l: Place): string {
  if (l.venue_lat == null || l.venue_lng == null) return l.venue_city;
  let best: string | null = null, bestKm = HUB_RADIUS_KM;
  for (const h of HUBS) { const d = km(l.venue_lat, l.venue_lng, h.lat, h.lng); if (d <= bestKm) { best = h.name; bestKm = d; } }
  return best ?? l.venue_city;
}

export function useCity(listings: Place[] | undefined) {
  // Cities with nights on, busiest first, each with a centre from its venues.
  const cities = useMemo(() => {
    const m = new Map<string, { name: string; n: number; lat: number; lng: number; k: number }>();
    for (const l of listings ?? []) {
      const name = cityOf(l);
      const c = m.get(name) ?? { name, n: 0, lat: 0, lng: 0, k: 0 };
      c.n++;
      if (l.venue_lat != null && l.venue_lng != null) { c.lat += l.venue_lat; c.lng += l.venue_lng; c.k++; }
      m.set(name, c);
    }
    const list = [...m.values()].map((c) => ({ name: c.name, count: c.n, lat: c.k ? c.lat / c.k : null, lng: c.k ? c.lng / c.k : null }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return list.length ? [{ name: ALL, count: listings!.length, lat: null, lng: null }, ...list] : list;
  }, [listings]);

  const [chosen, setChosen] = useState<string | null>(read);
  const [guess, setGuess] = useState<string | null>(null);
  const [detected, setDetected] = useState(false);

  useEffect(() => {
    if (!GUESS_FROM_CONNECTION || chosen || !cities.length) return;
    let off = false;
    fetch('/api/geo').then((r) => (r.ok ? r.json() : null)).then((g: { city: string | null; lat: number | null; lng: number | null } | null) => {
      if (off || !g) return;
      const byName = g.city && cities.find((c) => c.name.toLowerCase() === g.city!.toLowerCase());
      const near = g.lat != null && g.lng != null
        ? cities.filter((c) => c.name !== ALL && c.lat != null).sort((a, b) => dist(g.lat!, g.lng!, a.lat!, a.lng!) - dist(g.lat!, g.lng!, b.lat!, b.lng!))[0]
        : undefined;
      const pick = (byName || near)?.name;
      if (pick) { setGuess(pick); setDetected(true); }
    }).catch(() => {});
    return () => { off = true; };
  }, [chosen, cities]);

  const valid = (c: string | null) => (c && cities.some((x) => x.name === c) ? c : null);
  const city = valid(chosen) ?? valid(guess) ?? valid(DEMO_DEFAULT) ?? cities[0]?.name ?? null;
  const choose = (c: string) => { write(c); setChosen(c); };
  return { cities, city, choose, detected: detected && !chosen };
}
