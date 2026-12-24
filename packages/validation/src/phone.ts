/**
 * Normalises a Kenyan mobile number to 254XXXXXXXXX, or returns null.
 * Accepts 07XX, 01XX, +254 and 254, plus the bare nine digits typed after a fixed +254 prefix.
 */
export function normalisePhone(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, '');
  const match = /^(?:\+?254|0)?([17]\d{8})$/.exec(compact);
  return match ? `254${match[1]}` : null;
}
