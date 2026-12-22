/**
 * Normalises a Kenyan mobile number to 254XXXXXXXXX, or returns null.
 * Accepts 07XX, 01XX, +254 and 254, plus the bare nine digits typed after a fixed +254 prefix.
 */
export function normalisePhone(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, '');
  const match = /^(?:\+?254|0)?([17]\d{8})$/.exec(compact);
  return match ? `254${match[1]}` : null;
}

/** 254712345678 → 0712 345 678 */
export function formatPhone(phone: string): string {
  const match = /^254(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : phone;
}

/** Whole shillings only: 1240 → "KSh 1,240". */
export function formatKsh(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Money must be a whole number of shillings');
  const digits = Math.abs(amount)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');
  return `${amount < 0 ? '− ' : ''}KSh ${digits}`;
}
