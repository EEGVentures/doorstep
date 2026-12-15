// Doorstep event template: the columns, and turning filled-in rows into events for staff_import_events().
// Shared by the staff form, the spreadsheet import and the tests. The database checks every rule again
// (supabase/migrations/20261214120000_staff_event_import.sql); this file gives instant, per-row feedback.
//
// One row per ticket type. Rows with the same title, venue, city, date and start time are one event, and a
// row with every event column blank is another ticket type for the event above it.
// Prices are the TOTAL the customer pays, fees included (never "free"); the booking fee is part of it.

export type Cell = string | number | boolean | Date | null | undefined;

export const CATEGORIES = ['Theatre', 'Music', 'Comedy', 'Ballet & Opera', 'Classical', 'Jazz & Blues', 'Club nights', 'Quiz & games', 'Family', 'Talks'] as const;
export type Category = (typeof CATEGORIES)[number];

export type ColumnKey =
  | 'title' | 'category' | 'venue' | 'city' | 'postcode' | 'address' | 'date' | 'doors' | 'starts'
  | 'description' | 'image_url' | 'promoter' | 'ticket_type' | 'total' | 'fee' | 'face_value' | 'capacity'
  | 'max_per_account' | 'status' | 'visibility';

export type Column = { key: ColumnKey; header: string; required: boolean; perEvent: boolean; help: string; example: string };

/** The template's columns, in order. Headers are matched ignoring case, spaces and the "*" marker. */
export const COLUMNS: Column[] = [
  { key: 'title', header: 'Event title*', required: true, perEvent: true, help: 'As customers will see it.', example: 'Late Laughs Comedy Club' },
  { key: 'category', header: 'Category*', required: true, perEvent: true, help: `One of: ${CATEGORIES.join(', ')}.`, example: 'Comedy' },
  { key: 'venue', header: 'Venue name*', required: true, perEvent: true, help: 'Matched to an existing venue by name and city.', example: 'The Globe' },
  { key: 'city', header: 'Venue city*', required: true, perEvent: true, help: 'Town or city.', example: 'Cardiff' },
  { key: 'postcode', header: 'Venue postcode', required: false, perEvent: true, help: 'Only needed for a venue that is new to Doorstep.', example: 'CF24 3LJ' },
  { key: 'address', header: 'Venue address', required: false, perEvent: true, help: 'Street address, for a new venue.', example: '125 Albany Rd' },
  { key: 'date', header: 'Date*', required: true, perEvent: true, help: 'DD/MM/YYYY.', example: '14/02/2027' },
  { key: 'doors', header: 'Doors time*', required: true, perEvent: true, help: '24-hour HH:MM, venue local time.', example: '19:00' },
  { key: 'starts', header: 'Start time*', required: true, perEvent: true, help: '24-hour HH:MM, venue local time.', example: '19:45' },
  { key: 'description', header: 'Description', required: false, perEvent: true, help: 'Up to 4,000 characters. Never use the word "free".', example: 'Four of the best acts on the circuit, hosted by a local favourite.' },
  { key: 'image_url', header: 'Image URL', required: false, perEvent: true, help: 'https:// link to the artwork, no baked-in text.', example: '' },
  { key: 'promoter', header: 'Promoter', required: false, perEvent: true, help: 'Who is putting the show on (staff only, not shown to customers).', example: 'Ernest Promotions' },
  { key: 'ticket_type', header: 'Ticket type*', required: true, perEvent: false, help: 'e.g. Standard, Front row. For another ticket type, add a row underneath with only the ticket columns filled in.', example: 'Standard' },
  { key: 'total', header: 'Total price £ (fees included)*', required: true, perEvent: false, help: 'What the customer pays per ticket, all fees included.', example: '12.50' },
  { key: 'fee', header: 'Booking fee £ (part of total)', required: false, perEvent: false, help: 'The part of the total that is our booking fee. Blank means £0.', example: '1.50' },
  { key: 'face_value', header: 'Face value £', required: false, perEvent: false, help: 'The original ticket price, if known. Staff only.', example: '22.00' },
  { key: 'capacity', header: 'Tickets available*', required: true, perEvent: false, help: 'How many of this ticket type we can sell.', example: '40' },
  { key: 'max_per_account', header: 'Max tickets per account', required: false, perEvent: true, help: '1 to 50. Blank means 6. Raise for family block bookings.', example: '6' },
  { key: 'status', header: 'Status', required: false, perEvent: true, help: 'Draft (default, hidden) or On sale (live once added).', example: 'Draft' },
  { key: 'visibility', header: 'Visibility', required: false, perEvent: true, help: 'Public (default) or Unlisted (link only, e.g. partner shows).', example: 'Public' },
];

export type TicketTypeInput = { name: string; total_pence: number; fee_pence: number; face_value_pence: number | null; capacity: number };
export type EventInput = {
  title: string; category: string;
  venue: { name: string; city: string; postcode?: string; address?: string };
  date: string; doors: string; starts: string;
  description?: string; image_url?: string; promoter?: string;
  max_per_account: number; status: 'draft' | 'on_sale'; visibility: 'public' | 'unlisted';
  ticket_types: TicketTypeInput[];
};
/** An event plus the spreadsheet rows it came from (1-based, as the spreadsheet numbers them). */
export type ParsedEvent = { rows: number[]; event: EventInput };
export type RowProblem = { row: number; message: string };

const norm = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9£]+/g, ' ').trim();
const text = (c: Cell) => (c == null ? '' : c instanceof Date ? c.toISOString() : String(c)).trim();

/** Customer-facing text must never say "free" (Ken's CMA advice, 8 Dec 2026). Mirrors ds_has_free_wording(). */
export const hasFreeWording = (s: string | undefined | null) => /\bfree\b/i.test(s ?? '');

export function matchCategory(s: string): Category | null {
  const k = norm(s.replace(/&/g, ' and '));
  return CATEGORIES.find((c) => norm(c.replace(/&/g, ' and ')) === k) ?? null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Excel serial day (1900 date system) to YYYY-MM-DD. */
function serialToDate(n: number) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** DD/MM/YYYY, D/M/YY, YYYY-MM-DD, a Date, or an Excel serial number. UK order, never US. */
export function parseDate(c: Cell): string | null {
  if (c == null || c === '') return null;
  if (c instanceof Date) return isNaN(c.getTime()) ? null : `${c.getUTCFullYear()}-${pad(c.getUTCMonth() + 1)}-${pad(c.getUTCDate())}`;
  if (typeof c === 'number') return c > 20000 && c < 80000 ? serialToDate(c) : null;
  const s = String(c).trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) { d = +r[1]; m = +r[2]; y = r[3].length === 2 ? 2000 + +r[3] : +r[3]; }
  else if (/^\d+(\.\d+)?$/.test(s)) return parseDate(Number(s));
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** 19:30, 19.30, 1930, 7:30pm, 7pm, a Date, or an Excel time fraction. Returns HH:MM. */
export function parseTime(c: Cell): string | null {
  if (c == null || c === '') return null;
  if (c instanceof Date) return isNaN(c.getTime()) ? null : `${pad(c.getUTCHours())}:${pad(c.getUTCMinutes())}`;
  if (typeof c === 'number') {
    if (c >= 0 && c < 1) { const mins = Math.round(c * 1440) % 1440; return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; }
    if (Number.isInteger(c) && c < 24) return `${pad(c)}:00`;
    if (Number.isInteger(c) && c >= 100 && c < 2400) return parseTime(String(c).padStart(4, '0'));
    if (c >= 1) return parseTime(c - Math.floor(c)); // a date-time serial: keep the time part
    return null;
  }
  const s = String(c).trim().toLowerCase().replace(/\s+/g, '');
  const r = /^(\d{1,2})(?:[:.]?(\d{2}))?(?::\d{2})?(am|pm)?$/.exec(s);
  if (!r) return null;
  let h = +r[1]; const min = r[2] ? +r[2] : 0;
  if (r[3]) { if (h < 1 || h > 12) return null; if (r[3] === 'pm' && h !== 12) h += 12; if (r[3] === 'am' && h === 12) h = 0; }
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** "£12.50", "12.5", 12.5 → 1250 pence. Up to two decimal places; no negatives. */
export function parsePounds(c: Cell): number | null {
  if (c == null || c === '') return null;
  if (typeof c === 'number') return c >= 0 && Number.isFinite(c) ? Math.round(c * 100) : null;
  const s = String(c).trim().replace(/^£\s*/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [p, q = ''] = s.split('.');
  return Number(p) * 100 + Number(q.padEnd(2, '0'));
}

function parseWholeNumber(c: Cell): number | null {
  if (c == null || c === '') return null;
  const s = String(c).trim().replace(/,/g, '');
  return /^\d+$/.test(s) ? Number(s) : null;
}

/** Splits CSV text (RFC 4180: quoted fields, doubled quotes, newlines in quotes). */
export function parseCsv(input: string): string[][] {
  const s = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export const csvTemplate = () => COLUMNS.map((c) => (/[",]/.test(c.header) ? `"${c.header.replace(/"/g, '""')}"` : c.header)).join(',') + '\r\n';

/**
 * Turns spreadsheet rows (header row first, anywhere in the first 10 rows) into events, with a list of
 * problems by spreadsheet row. Events with any problem are left out of `events`.
 */
export function rowsToEvents(table: Cell[][]): { events: ParsedEvent[]; problems: RowProblem[] } {
  const problems: RowProblem[] = [];
  const headerAt = table.slice(0, 10).findIndex((r) => (r ?? []).some((c) => norm(text(c)) === norm('Event title')));
  if (headerAt < 0) return { events: [], problems: [{ row: 1, message: 'No header row found. Use the Doorstep event template: the first row must start with "Event title*".' }] };

  const headers = (table[headerAt] ?? []).map((c) => norm(text(c)));
  const colOf = new Map<ColumnKey, number>();
  for (const col of COLUMNS) {
    const i = headers.findIndex((h) => h === norm(col.header) || h === norm(col.header.replace(/\s*\(.*\)/, '')));
    if (i >= 0) colOf.set(col.key, i);
  }
  const missing = COLUMNS.filter((c) => c.required && !colOf.has(c.key)).map((c) => c.header.replace('*', ''));
  if (missing.length) return { events: [], problems: [{ row: headerAt + 1, message: `Missing columns: ${missing.join(', ')}. Use the Doorstep event template.` }] };

  type Group = { rows: number[]; event: EventInput; first: Record<string, string>; bad: boolean };
  const groups = new Map<string, Group>();
  const EVENT_KEYS = COLUMNS.filter((c) => c.perEvent).map((c) => c.key);
  let previous: Cell[] | null = null; // the last row that named its event

  for (let r = headerAt + 1; r < table.length; r++) {
    const raw = table[r] ?? [];
    const at = (row: Cell[], k: ColumnKey): Cell => { const i = colOf.get(k); return i == null ? null : row[i]; };
    if (COLUMNS.every((c) => text(at(raw, c.key)) === '')) continue; // blank row
    // A row with no event columns at all is another ticket type for the event above it.
    const continues = previous != null && EVENT_KEYS.every((k) => text(at(raw, k)) === '');
    const get = (k: ColumnKey): Cell => (continues && EVENT_KEYS.includes(k) ? at(previous!, k) : at(raw, k));
    if (!continues) previous = raw;
    const rowNo = r + 1;
    const errs: string[] = [];

    const title = text(get('title'));
    const categoryRaw = text(get('category'));
    const category = matchCategory(categoryRaw);
    const venue = text(get('venue')), city = text(get('city'));
    const date = parseDate(get('date')), doors = parseTime(get('doors')), starts = parseTime(get('starts'));
    const total = parsePounds(get('total'));
    const feeCell = get('fee');
    const fee = text(feeCell) === '' ? 0 : parsePounds(feeCell);
    const faceCell = get('face_value');
    const face = text(faceCell) === '' ? null : parsePounds(faceCell);
    const capacity = parseWholeNumber(get('capacity'));
    const maxCell = get('max_per_account');
    const maxPerAccount = text(maxCell) === '' ? 6 : parseWholeNumber(maxCell);
    const statusRaw = norm(text(get('status')));
    const visRaw = norm(text(get('visibility')));
    const ticketType = text(get('ticket_type'));
    const description = text(get('description')), promoter = text(get('promoter')), image = text(get('image_url'));

    if (!title) errs.push('Event title is missing.');
    if (!category) errs.push(categoryRaw ? `"${categoryRaw}" is not a Doorstep category. Use one of: ${CATEGORIES.join(', ')}.` : 'Category is missing.');
    if (!venue || !city) errs.push('Venue name and city are needed.');
    if (!date) errs.push(text(get('date')) ? `Date "${text(get('date'))}" not recognised. Use DD/MM/YYYY.` : 'Date is missing.');
    if (!doors) errs.push('Doors time is missing or not HH:MM.');
    if (!starts) errs.push('Start time is missing or not HH:MM.');
    if (doors && starts && doors > starts) errs.push('Doors must open at or before the start time.');
    if (!ticketType) errs.push('Ticket type is missing.');
    if (total == null) errs.push('Total price is missing or not a number (e.g. 12.50).');
    if (fee == null) errs.push('Booking fee is not a number (e.g. 1.50).');
    if (total != null && fee != null && fee > total) errs.push('Booking fee is more than the total price. The total includes the fee.');
    if (face === null && text(faceCell) !== '') errs.push('Face value is not a number.');
    if (capacity == null || capacity < 1) errs.push('Tickets available must be a whole number, 1 or more.');
    if (maxPerAccount == null || maxPerAccount < 1 || maxPerAccount > 50) errs.push('Max tickets per account must be 1 to 50.');
    if (statusRaw && !['draft', 'on sale', 'onsale', 'on_sale', 'live'].includes(statusRaw)) errs.push('Status must be Draft or On sale.');
    if (visRaw && !['public', 'unlisted'].includes(visRaw)) errs.push('Visibility must be Public or Unlisted.');
    if (image && !/^https:\/\//i.test(image)) errs.push('Image URL must start with https://.');
    if ([title, description, promoter, ticketType].some(hasFreeWording)) errs.push('Remove the word "free". Prices show as the total, fees included.');

    const key = [title, venue, city, date ?? text(get('date')), starts ?? text(get('starts'))].map((x) => x.toLowerCase()).join('|');
    let g = groups.get(key);
    const firstValues: Record<string, string> = Object.fromEntries(COLUMNS.filter((c) => c.perEvent).map((c) => [c.key, text(get(c.key))]));
    if (!g) {
      g = {
        rows: [], bad: false, first: firstValues,
        event: {
          title, category: category ?? categoryRaw, venue: { name: venue, city, postcode: text(get('postcode')) || undefined, address: text(get('address')) || undefined },
          date: date ?? '', doors: doors ?? '', starts: starts ?? '',
          description: description || undefined, image_url: image || undefined, promoter: promoter || undefined,
          max_per_account: maxPerAccount ?? 6,
          status: ['on sale', 'onsale', 'on_sale', 'live'].includes(statusRaw) ? 'on_sale' : 'draft',
          visibility: visRaw === 'unlisted' ? 'unlisted' : 'public',
          ticket_types: [],
        },
      };
      groups.set(key, g);
    } else {
      // Later rows of the same event may leave event columns blank; anything filled in must match the first row.
      for (const c of COLUMNS.filter((c) => c.perEvent)) {
        const v = firstValues[c.key];
        if (v && v !== g.first[c.key]) errs.push(`${c.header.replace('*', '')} differs from row ${g.rows[0]} for the same event.`);
      }
      if (g.event.ticket_types.some((t) => t.name.toLowerCase() === ticketType.toLowerCase())) errs.push(`Ticket type "${ticketType}" is already on row ${g.rows[0]}'s event.`);
    }
    g.rows.push(rowNo);
    if (errs.length) { g.bad = true; errs.forEach((message) => problems.push({ row: rowNo, message })); continue; }
    g.event.ticket_types.push({ name: ticketType, total_pence: total!, fee_pence: fee!, face_value_pence: face, capacity: capacity! });
  }

  if (groups.size === 0 && problems.length === 0) problems.push({ row: headerAt + 2, message: 'No events found under the header row.' });
  const events = [...groups.values()].filter((g) => !g.bad).map((g) => ({ rows: g.rows, event: g.event }));
  return { events, problems };
}
