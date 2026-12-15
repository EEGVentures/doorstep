import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COLUMNS, csvTemplate, hasFreeWording, matchCategory, parseCsv, parseDate, parsePounds, parseTime, rowsToEvents, type Cell,
} from '../../src/lib/eventImport.js';
import { readXlsx } from '../../src/lib/xlsx.js';

const file = (p: string) => new Uint8Array(readFileSync(new URL(p, import.meta.url)));
const headers = COLUMNS.map((c) => c.header);
/** Builds a sheet from partial rows keyed by column key. */
const sheet = (...rows: Partial<Record<(typeof COLUMNS)[number]['key'], Cell>>[]): Cell[][] =>
  [headers, ...rows.map((r) => COLUMNS.map((c) => r[c.key] ?? ''))];
const base = {
  title: 'Late Laughs', category: 'Comedy', venue: 'The Globe', city: 'Cardiff', date: '14/02/2027', doors: '19:00', starts: '19:45',
  ticket_type: 'Standard', total: '12.50', fee: '1.50', capacity: '40',
};

describe('event template', () => {
  it('the downloadable CSV and XLSX headers match the importer columns', () => {
    expect(readFileSync(new URL('../../public/templates/doorstep-event-import-template.csv', import.meta.url), 'utf8')).toBe(csvTemplate());
    const rows = readXlsx(file('../../public/templates/doorstep-event-import-template.xlsx'));
    expect(rows[0]).toEqual(headers);
    expect(rows.slice(1).every((r) => r.every((c) => c == null))).toBe(true); // empty, ready to fill in
  });

  it('reads a filled-in XLSX: dates, times and prices from Excel cells, continuation rows as extra ticket types', () => {
    const { events, problems } = rowsToEvents(readXlsx(file('./fixtures/event-import-filled.xlsx')));
    expect(problems).toEqual([]);
    expect(events).toHaveLength(2);
    const [comedy, ice] = events;
    expect(comedy.rows).toEqual([2, 3]);
    expect(comedy.event).toMatchObject({ title: 'Late Laughs Comedy Club', category: 'Comedy', doors: '19:00', starts: '19:45', status: 'draft', visibility: 'public', max_per_account: 6 });
    expect(comedy.event.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(comedy.event.ticket_types).toEqual([
      { name: 'Standard', total_pence: 1250, fee_pence: 150, face_value_pence: 1800, capacity: 40 },
      { name: 'Front row', total_pence: 1800, fee_pence: 200, face_value_pence: 2500, capacity: 10 },
    ]);
    expect(ice.event).toMatchObject({ status: 'on_sale', visibility: 'unlisted', max_per_account: 12, venue: { name: 'Riverside Arena', city: 'Bristol', postcode: 'BS1 4XX' } });
  });

  it('the template never says "free"', () => {
    expect(COLUMNS.filter((c) => hasFreeWording(c.example))).toEqual([]);
  });
});

describe('cell parsing', () => {
  it('reads UK dates, never US order', () => {
    expect(parseDate('03/04/2027')).toBe('2027-04-03');
    expect(parseDate('3/4/27')).toBe('2027-04-03');
    expect(parseDate('2027-04-03')).toBe('2027-04-03');
    expect(parseDate(46480)).toBe('2027-04-03'); // Excel serial
    expect(parseDate('31/02/2027')).toBeNull();
    expect(parseDate('next friday')).toBeNull();
  });
  it('reads times in the ways people type them', () => {
    expect(['19:30', '19.30', '1930', '7:30pm', '7.30 PM'].map(parseTime)).toEqual(Array(5).fill('19:30'));
    expect(parseTime('7pm')).toBe('19:00');
    expect(parseTime('12am')).toBe('00:00');
    expect(parseTime(0.8125)).toBe('19:30'); // Excel time
    expect(parseTime('25:00')).toBeNull();
  });
  it('turns pounds into integer pence without float drift', () => {
    expect(parsePounds('£12.50')).toBe(1250);
    expect(parsePounds('0.29')).toBe(29);
    expect(parsePounds(19.99)).toBe(1999);
    expect(parsePounds('1,250')).toBe(125000);
    expect(parsePounds('-1')).toBeNull();
    expect(parsePounds('12.505')).toBeNull();
  });
  it('matches categories from the fixed list only', () => {
    expect(matchCategory('jazz and blues')).toBe('Jazz & Blues');
    expect(matchCategory('CLUB NIGHTS')).toBe('Club nights');
    expect(matchCategory('Bingo')).toBeNull();
  });
  it('splits CSV with quotes, commas and line breaks in fields', () => {
    expect(parseCsv('a,"b, c","say ""hi""\nthere"\r\n1,2,3\n')).toEqual([['a', 'b, c', 'say "hi"\nthere'], ['1', '2', '3']]);
  });
  it('flags "free" as a word, not inside other words', () => {
    expect(hasFreeWording('Free entry')).toBe(true);
    expect(hasFreeWording('FREE!')).toBe(true);
    expect(hasFreeWording('Freedom tour')).toBe(false);
  });
});

describe('rows to events', () => {
  it('groups rows for the same event into ticket types', () => {
    const { events, problems } = rowsToEvents(sheet(base, { ...base, ticket_type: 'Front row', total: '20', fee: '' }, { ...base, title: 'Other show', category: 'music' }));
    expect(problems).toEqual([]);
    expect(events.map((e) => [e.event.title, e.rows, e.event.ticket_types.length])).toEqual([['Late Laughs', [2, 3], 2], ['Other show', [4], 1]]);
    expect(events[0].event.ticket_types[1]).toMatchObject({ total_pence: 2000, fee_pence: 0 });
    expect(events[1].event.category).toBe('Music');
  });

  it('reports every problem against its spreadsheet row and leaves bad events out', () => {
    const { events, problems } = rowsToEvents(sheet(
      base,
      { ...base, title: 'Bad', category: 'Bingo', date: '30/02/2027', doors: '21:00', starts: '20:00', total: 'twelve', capacity: '0' },
      { ...base, title: 'Free Friday' },
      { ...base, title: 'Fees', total: '5', fee: '6', max_per_account: '80', status: 'Live soon', image_url: 'http://x' },
    ));
    expect(events.map((e) => e.event.title)).toEqual(['Late Laughs']);
    const byRow = (n: number) => problems.filter((p) => p.row === n).map((p) => p.message).join(' | ');
    expect(byRow(3)).toMatch(/"Bingo" is not a Doorstep category/);
    expect(byRow(3)).toMatch(/Date "30\/02\/2027" not recognised/);
    expect(byRow(3)).toMatch(/Doors must open at or before/);
    expect(byRow(3)).toMatch(/Total price is missing or not a number/);
    expect(byRow(3)).toMatch(/Tickets available must be/);
    expect(byRow(4)).toMatch(/word "free"/);
    expect(byRow(5)).toMatch(/Booking fee is more than the total/);
    expect(byRow(5)).toMatch(/Max tickets per account must be 1 to 50/);
    expect(byRow(5)).toMatch(/Status must be Draft or On sale/);
    expect(byRow(5)).toMatch(/Image URL must start with https/);
  });

  it('catches a repeated ticket type and event columns that contradict the first row', () => {
    const { problems } = rowsToEvents(sheet({ ...base, promoter: 'A' }, { ...base, total: '9', promoter: 'A' }, { ...base, ticket_type: 'Box', promoter: 'B' }, { ...base, ticket_type: 'VIP' }));
    expect(problems.map((p) => p.row)).toEqual([3, 4]);
    expect(problems[0].message).toMatch(/already on row 2/);
    expect(problems[1].message).toMatch(/Promoter differs from row 2/);
  });

  it('needs the template header and its required columns', () => {
    expect(rowsToEvents([['Name', 'When'], ['x', 'y']]).problems[0].message).toMatch(/No header row found/);
    expect(rowsToEvents([['Event title*', 'Category*'], ['x', 'Comedy']]).problems[0].message).toMatch(/Missing columns: Venue name/);
    expect(rowsToEvents([headers]).problems[0].message).toMatch(/No events found/);
  });

  it('a continuation row with no event above it is an error, not a silent drop', () => {
    const { events, problems } = rowsToEvents(sheet({ ticket_type: 'Standard', total: '5', capacity: '10' }));
    expect(events).toEqual([]);
    expect(problems.some((p) => p.row === 2 && /Event title is missing/.test(p.message))).toBe(true);
  });
});
