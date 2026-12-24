import { COUNTRIES, countryOfPhone, here } from '@kiosk/shared-types';

/** 254712345678 → 0712 345 678 */
export function formatPhone(phone: string): string {
  const country = countryOfPhone(phone);
  if (!country) return phone;
  const local = `0${phone.slice(COUNTRIES[country].phone.prefix.length)}`;
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

/** Enough of a number to recognise it, not enough to call it: `0712 ••• 678`. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const shown = formatPhone(phone).replaceAll(' ', '');
  return shown.startsWith('deleted') ? 'Deleted' : `${shown.slice(0, 4)} ••• ${shown.slice(-3)}`;
}
/** `amina@example.com` → `a•••@example.com`. */
export const maskEmail = (email: string | null | undefined) =>
  email ? email.replace(/^(.)[^@]*/, '$1•••') : '';
/** Everything but the last three characters. */
export const maskCode = (code: string) => `••••${code.slice(-3)}`;

/**
 * An amount as people there write it: 1240 → "KSh 1,240", or "GH₵ 12.40" where the smallest coin still counts. Amounts
 * are always whole numbers of the smallest one, so nothing is ever rounded.
 */
export function formatMoney(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Money must be a whole number');
  const { label, minor } = here().currency;
  const size = Math.abs(amount);
  const digits = Math.floor(size / minor)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');
  const cents = minor > 1 ? `.${String(size % minor).padStart(2, '0')}` : '';
  return `${amount < 0 ? '− ' : ''}${label} ${digits}${cents}`;
}

const HOUR = 3_600_000;
/** A moment as the clock on the wall there shows it, held in UTC fields. */
export const localTime = (at: Date | string | number): Date =>
  new Date(new Date(at).getTime() + here().utcOffset * HOUR);
/** The other way round: "2026-12-24" and "09:00" there, as a real moment. */
export const fromLocal = (day: string, time = '00:00:00'): Date =>
  new Date(Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}Z`) - here().utcOffset * HOUR);

/** "+03:00", as PostgreSQL understands it. */
export const zoneOffset = (): string => `+${String(here().utcOffset).padStart(2, '0')}:00`;

/** How far that clock is ahead of UTC, in milliseconds. */
export const aheadBy = (): number => here().utcOffset * 3_600_000;

/** Minutes since midnight there. */
export const localMinutes = (date: Date): number => {
  const local = localTime(date);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};

/** Handles hours that run past midnight, such as 18:00 to 02:00. */
export function isWithinHours(opensAt: string, closesAt: string, date: Date): boolean {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const [open, close, now] = [minutes(opensAt), minutes(closesAt), localMinutes(date)];
  return open < close ? now >= open && now < close : now >= open || now < close;
}

/** What someone typed, as an amount: "1,240" or, where the smallest coin counts, "12.40". Null if it isn't one. */
export function parseMoney(text: string): number | null {
  const { minor } = here().currency;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s]/g, ''));
  if (!match || (match[2] && minor === 1)) return null;
  const amount = Number(match[1]) * minor + (match[2] ? Number(match[2].padEnd(2, '0')) : 0);
  return Number.isSafeInteger(amount) ? amount : null;
}
/** An amount ready to edit in a field, without the currency. */
export const moneyText = (amount: number): string =>
  here().currency.minor === 1 ? String(amount) : (amount / 100).toFixed(2);
