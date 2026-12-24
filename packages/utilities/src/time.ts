import { isWithinHours, localTime } from './local';

/** Always the shop's own time, whatever the phone's time zone or language data. */
const DAY = 86_400_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const clock = (at: Date | string | number) => localTime(at).toISOString().slice(11, 16);
const dayNumber = (at: Date | string | number) => Math.floor(localTime(at).getTime() / DAY);
export const daysAgo = (at: string, now = Date.now()) => dayNumber(now) - dayNumber(at);

export function dayName(at: Date | string | number, now = Date.now()): string {
  const diff = dayNumber(at) - dayNumber(now);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = localTime(at);
  // Most of a year away, "Fri 24 Dec" could be taken for this week.
  const year = Math.abs(diff) > 300 ? ` ${d.getUTCFullYear()}` : '';
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
}

/** Half-hour delivery times on one day (0 is today), while the business is open and at least 45 minutes away. */
export function slots(day: number, opensAt: string, closesAt: string, now = Date.now()): Date[] {
  const midnight = (dayNumber(now) + day) * DAY - localTime(0).getTime();
  return Array.from({ length: 48 }, (_, i) => new Date(midnight + i * 1_800_000)).filter(
    (d) => d.getTime() >= now + 45 * 60_000 && isWithinHours(opensAt, closesAt, d),
  );
}
export const slotDays = (opensAt: string, closesAt: string, now = Date.now()) =>
  [0, 1, 2, 3, 4, 5].filter((d) => slots(d, opensAt, closesAt, now).length > 0);
