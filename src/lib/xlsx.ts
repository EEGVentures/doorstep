// Reads the first worksheet (or the one named "Events") of an .xlsx file into rows of cells.
// Small on purpose: staff upload the Doorstep event template, filled in with Excel, Numbers or
// Google Sheets. Text comes back as strings and numbers as numbers (dates and times stay Excel
// serial numbers; the importer knows which columns hold them).
import { unzipSync, strFromU8 } from 'fflate';

export type Cell = string | number | boolean | null;

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

/** Joins every <t> run inside an element (shared strings and inline strings can be split into runs). */
const textRuns = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => decode(m[1] ?? '')).join('');

const colIndex = (ref: string) => {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export function readXlsx(bytes: Uint8Array): Cell[][] {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new Error('That file is not a readable .xlsx spreadsheet.'); }
  const read = (path: string) => (files[path] ? strFromU8(files[path]) : '');

  const workbook = read('xl/workbook.xml');
  const rels = read('xl/_rels/workbook.xml.rels');
  if (!workbook) throw new Error('That file is not a readable .xlsx spreadsheet.');
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({
    name: decode(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? ''),
    rid: /\br:id="([^"]*)"/.exec(m[0])?.[1] ?? /\bid="([^"]*)"/.exec(m[0])?.[1] ?? '',
  }));
  const sheet = sheets.find((s) => s.name.trim().toLowerCase() === 'events') ?? sheets[0];
  if (!sheet) throw new Error('That spreadsheet has no sheets.');
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${sheet.rid}"`));
  let target = /Target="([^"]*)"/.exec(rel ?? '')?.[1] ?? 'worksheets/sheet1.xml';
  target = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  const sheetXml = read(target);
  if (!sheetXml) throw new Error('Could not find the events sheet in that file.');

  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textRuns(m[1]));

  const rows: Cell[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(/\br="(\d+)"/.exec(rowMatch[1])?.[1] ?? rows.length + 1) - 1;
    const row: Cell[] = [];
    for (const c of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const body = c[2] ?? '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const idx = ref ? colIndex(ref) : row.length;
      const type = /\bt="([^"]*)"/.exec(attrs)?.[1] ?? 'n';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = null;
      if (type === 's') value = v == null ? null : shared[Number(v)] ?? null;
      else if (type === 'inlineStr') value = textRuns(body);
      else if (type === 'str') value = v == null ? null : decode(v);
      else if (type === 'b') value = v === '1';
      else if (type === 'e') value = null;
      else value = v == null || v === '' ? null : Number(v);
      row[idx] = value;
    }
    rows[r] = Array.from(row, (x) => x ?? null);
  }
  return Array.from(rows, (x) => x ?? []);
}
