import { isWithinHours } from '@kiosk/utilities';

/** Kenya is UTC+3 all year, so these don't depend on the phone's time zone or language data. */
const OFFSET = 3 * 3_600_000;
const DAY = 86_400_000;
const nairobi = (at: Date | string | number) => new Date(new Date(at).getTime() + OFFSET);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const clock = (at: Date | string | number) => nairobi(at).toISOString().slice(11, 16);
const dayNumber = (at: Date | string | number) => Math.floor(nairobi(at).getTime() / DAY);
export const daysAgo = (at: string, now = Date.now()) => dayNumber(now) - dayNumber(at);

export function dayName(at: Date | string | number, now = Date.now()): string {
  const diff = dayNumber(at) - dayNumber(now);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = nairobi(at);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Half-hour delivery times on one day (0 is today), while the business is open and at least 45 minutes away. */
export function slots(day: number, opensAt: string, closesAt: string, now = Date.now()): Date[] {
  const midnight = (dayNumber(now) + day) * DAY - OFFSET;
  return Array.from({ length: 48 }, (_, i) => new Date(midnight + i * 1_800_000)).filter(
    (d) => d.getTime() >= now + 45 * 60_000 && isWithinHours(opensAt, closesAt, d),
  );
}
export const slotDays = (opensAt: string, closesAt: string, now = Date.now()) =>
  [0, 1, 2, 3, 4, 5].filter((d) => slots(d, opensAt, closesAt, now).length > 0);
