import { z } from 'zod';
import { isoDate, timeOfDay } from './common';

/**
 * When a shop takes orders. A period that ends at or before it starts runs past midnight and belongs to the day it
 * starts on, so 18:00 to 02:00 is an evening. 00:00 to 00:00 is the whole day.
 */
export const period = z.strictObject({ from: timeOfDay, to: timeOfDay });
export type Period = z.infer<typeof period>;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Why these can't all be true of one day, or null. */
export function clash(periods: readonly Period[]): string | null {
  const sorted = [...periods].sort((a, b) => minutes(a.from) - minutes(b.from));
  for (const [i, p] of sorted.entries()) {
    if (p.from === p.to && p.from !== '00:00') return 'Choose different times';
    const next = sorted[i + 1];
    if (next && (minutes(p.to) <= minutes(p.from) || minutes(next.from) < minutes(p.to)))
      return 'Two of these times overlap';
  }
  return null;
}
const periods = z
  .array(period)
  .max(4, 'Up to four times a day')
  .superRefine((all, ctx) => {
    const wrong = clash(all);
    if (wrong) ctx.addIssue({ code: 'custom', message: wrong });
  });
export const weekday = z.number().int().min(0).max(6);
const dayHours = z.strictObject({ day: weekday, periods });
/** Sunday is 0. A day that isn't listed, or has no times, is closed. */
export const week = z.array(dayHours).max(7);
export const specialDay = z.strictObject({
  date: z.iso.date(),
  /** What it is, for customers: "Eid", "Stocktaking". */
  name: z.string().trim().max(60).default(''),
  /** Empty means closed. */
  periods,
});
export type SpecialDay = z.infer<typeof specialDay>;

export const setHoursBody = z.strictObject({
  week: week
    .refine((w) => new Set(w.map((d) => d.day)).size === w.length, 'A day is listed twice')
    .refine((w) => w.some((d) => d.periods.length), 'Add opening hours for at least one day')
    .optional(),
  specialDays: z
    .array(specialDay)
    .max(60, 'Up to 60 days')
    .refine((s) => new Set(s.map((d) => d.date)).size === s.length, 'A date is listed twice')
    .optional(),
  /** Whether customers may order now for a later time, also while the shop is closed. */
  takesScheduled: z.boolean().optional(),
});
export const PAUSE_KINDS = ['paused', 'closed', 'emergency'] as const;
export const pauseBody = z
  .strictObject({
    kind: z.enum(PAUSE_KINDS),
    /** Leave both out to stay closed until somebody opens it again. */
    minutes: z
      .number()
      .int()
      .min(5)
      .max(60 * 24 * 60)
      .optional(),
    untilNextOpening: z.literal(true).optional(),
    /** Customers see it. */
    note: z.string().trim().max(120).default(''),
  })
  .refine((b) => !(b.minutes && b.untilNextOpening), { message: 'Choose one', path: ['minutes'] });
export const reopenBody = z.strictObject({
  /** Outside its hours a shop opens for this long. Inside them it closes at the usual time. */
  minutes: z.number().int().min(15).max(1440).optional(),
});

export const OPEN_STATES = ['open', 'closing_soon', 'closed', 'paused', 'suspended'] as const;
export type OpenState = (typeof OPEN_STATES)[number];
/** A moment as the shop's own clock shows it, so no phone has to know the shop's time zone. */
export const moment = z.object({
  at: isoDate,
  /** 0 is today there. */
  inDays: z.number().int(),
  day: weekday,
  date: z.iso.date(),
  time: timeOfDay,
});
export type Moment = z.infer<typeof moment>;
export const availability = z.object({
  status: z.enum(OPEN_STATES),
  /** Whether an order for now would be taken. */
  accepting: z.boolean(),
  /** What closed it, when it isn't only the time of day. */
  cause: z.enum(['special_day', ...PAUSE_KINDS]).nullable(),
  note: z.string().nullable(),
  closes: moment.nullable(),
  /** Null when nobody knows yet. */
  opens: moment.nullable(),
  /** When this answer stops being true. */
  changesAt: isoDate.nullable(),
});
export type Availability = z.infer<typeof availability>;
const outPeriods = z.array(z.object({ from: z.string(), to: z.string() }));
const outWeek = z.array(z.object({ day: weekday, periods: outPeriods }));
const outSpecial = z.array(z.object({ date: z.string(), name: z.string(), periods: outPeriods }));
export const customerHours = availability.extend({
  week: outWeek,
  specialDays: outSpecial,
  /** The shop takes orders for later. */
  takesScheduled: z.boolean(),
  /** Real moments between which an order can be asked for, with the shop's minutes ahead of UTC then. */
  bookable: z.array(z.object({ from: isoDate, to: isoDate, offset: z.number() })),
});
export const shopHoursResponse = availability.extend({
  week: outWeek,
  specialDays: outSpecial,
  takesScheduled: z.boolean(),
  /** Scheduling is a choice KIOSK allows at all. */
  schedulingAllowed: z.boolean(),
  timezone: z.string(),
  today: z.iso.date(),
  /** Set while it is paused or closed by hand. */
  pause: z
    .object({ kind: z.enum(PAUSE_KINDS), until: moment.nullable(), note: z.string().nullable() })
    .nullable(),
  /** Opened outside its hours until then. */
  extraUntil: moment.nullable(),
  maxExtraMinutes: z.number().int(),
});
export type ShopHours = z.infer<typeof shopHoursResponse>;
export const HOUR_CHANGES = ['week', 'special_days', 'scheduling', 'paused', 'reopened', 'timezone'] as const;
