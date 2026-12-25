import { localTime } from './local';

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

interface Stretch {
  from: string;
  to: string;
  /** The shop's minutes ahead of UTC then. */
  offset: number;
}
export interface Slot {
  at: number;
  /** The day and time as the shop's own clock shows them. */
  day: string;
  time: string;
}
/**
 * The half hours that can be chosen while a shop is open, at least 45 minutes away and, for a delivery, while it sends
 * things out. The server worked out the stretches and checks the choice again.
 */
export function slotsIn(
  stretches: readonly Stretch[],
  deliveryHours: { from: string; to: string } | null = null,
  now = Date.now(),
): Slot[] {
  const half = 1_800_000;
  return stretches.flatMap(({ from, to, offset }) => {
    // The shop's clock and this country's may differ. The words are for the shop's.
    const shift = offset * 60_000 - localTime(0).getTime();
    const first = Math.ceil(Math.max(Date.parse(from), now + 45 * 60_000) / half) * half;
    const count = Math.max(0, Math.ceil((Date.parse(to) - first) / half));
    return Array.from({ length: count }, (_, i) => first + i * half)
      .map((at) => ({ at, day: dayName(at + shift, now + shift), time: clock(at + shift) }))
      .filter(({ time }) => {
        if (!deliveryHours) return true;
        const { from: a, to: b } = deliveryHours;
        return a < b ? time >= a && time < b : time >= a || time < b;
      });
  });
}
