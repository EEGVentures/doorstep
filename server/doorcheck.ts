// Door pass codes: 12 characters, A-Z and 2-9 without I, O, 0 or 1 (see generate_barcode()).
// A scanner or a person may add spaces, dashes or lower case; this undoes that. Returns null if
// what's left cannot be a Doorstep code, so no database lookup is made.
export const DOOR_CODE = /^[A-HJ-NP-Z2-9]{12}$/;

export function normaliseDoorCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  return DOOR_CODE.test(code) ? code : null;
}
