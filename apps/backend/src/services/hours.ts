import { COUNTRIES } from '@kiosk/shared-types';
import type {
  Availability,
  ConfigOf,
  customerHours,
  HOUR_CHANGES,
  Moment,
  Period,
  pauseBody,
  reopenBody,
  setHoursBody,
  shopHoursResponse,
  SpecialDay,
} from '@kiosk/validation';
import type { PAUSE_KINDS } from '@kiosk/validation';
import type { z } from 'zod';
import { transaction, type Tx } from '../db';
import { ApiError } from '../http/errors';
import type { Update } from '../database/model';
import { Business, type businesses, ShopHourChange, type BusinessDoc } from '../models/marketplace';
import { configAt } from './config';

/**
 * When a shop takes orders. Nothing here is switched over by a timer: the answer is worked out from the server's clock,
 * the shop's own time zone and what the shop chose, each time somebody asks. So a shop closes on time with no app open,
 * and opens again by itself. The list of shops, the checkout, the order and the payment all ask the same functions.
 */
const MINUTE = 60_000;
const DAY = 86_400_000;
/** How far ahead to look for the next opening. */
const LOOK = 62;
type Shop = Pick<
  BusinessDoc,
  | 'country'
  | 'timezone'
  | 'week'
  | 'specialDays'
  | 'opensAt'
  | 'closesAt'
  | 'open'
  | 'status'
  | 'pause'
  | 'openUntil'
  | 'takesScheduled'
>;
type Rules = ConfigOf<'opening'>;
type Span = { from: number; to: number };

// ---- Time zones ----

const formats = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();
/** Minutes ahead of UTC there at that moment. Clocks only ever change on a quarter of an hour. */
export function offsetAt(zone: string, at: number): number {
  const key = `${zone} ${Math.floor(at / (15 * MINUTE))}`;
  const known = offsets.get(key);
  if (known !== undefined) return known;
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
    formats.set(zone, format);
  }
  const name = format.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const [, sign, hours, minutes] = /GMT([+-])(\d+):(\d+)/.exec(name) ?? [];
  const offset = sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) : 0;
  if (offsets.size > 20_000) offsets.clear();
  offsets.set(key, offset);
  return offset;
}
export const zoneOf = (shop: Pick<Shop, 'country' | 'timezone'>): string =>
  shop.timezone ?? COUNTRIES[shop.country].timeZone;
/** That moment as the clock there shows it, held in UTC fields. */
const wall = (zone: string, at: number) => at + offsetAt(zone, at) * MINUTE;
/** The other way round. A time the clocks skip counts as just after; one that comes twice counts the first time. */
function real(zone: string, shown: number): number {
  const first = shown - offsetAt(zone, shown) * MINUTE;
  const second = shown - offsetAt(zone, first) * MINUTE;
  return second + offsetAt(zone, second) * MINUTE === shown ? second : Math.max(first, second);
}
const dateOf = (shown: number) => new Date(shown).toISOString().slice(0, 10);
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function momentOf(zone: string, at: number, now: number): Moment {
  const shown = wall(zone, at);
  return {
    at: new Date(at).toISOString(),
    inDays: Math.floor(shown / DAY) - Math.floor(wall(zone, now) / DAY),
    day: new Date(shown).getUTCDay(),
    date: dateOf(shown),
    time: new Date(shown).toISOString().slice(11, 16),
  };
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "tomorrow at 08:00" */
export const momentText = (m: Moment): string =>
  m.inDays === 0
    ? `today at ${m.time}`
    : m.inDays === 1
      ? `tomorrow at ${m.time}`
      : `on ${DAYS[m.day]} ${Number(m.date.slice(8))} ${MONTHS[Number(m.date.slice(5, 7)) - 1]} at ${m.time}`;

// ---- The schedule ----

/** The usual week. A shop that never set one is open at the same time every day. */
export const weekOf = (shop: Pick<Shop, 'week' | 'opensAt' | 'closesAt'>) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    periods: shop.week.length
      ? (shop.week.find((d) => d.day === day)?.periods ?? [])
      : [{ from: shop.opensAt, to: shop.closesAt }],
  }));

/** When the shop is open, one stretch after another. Ones that touch are joined, so midnight isn't a closing time. */
function* spans(shop: Shop, now: number, days = LOOK): Generator<Span> {
  const zone = zoneOf(shop);
  const week = weekOf(shop);
  // An evening that began yesterday may still be going on.
  const first = Math.floor(wall(zone, now) / DAY) * DAY - DAY;
  const extra = shop.openUntil && shop.openUntil.getTime() > now ? shop.openUntil.getTime() : null;
  let held: Span | null = extra ? { from: first - DAY, to: extra } : null;
  for (let i = 0; i <= days; i++) {
    const midnight = first + i * DAY;
    const special = shop.specialDays.find((d) => d.date === dateOf(midnight));
    const periods = special ? special.periods : week[new Date(midnight).getUTCDay()]!.periods;
    for (const { from, to } of [...periods].sort((a, b) => minutesOf(a.from) - minutesOf(b.from))) {
      const late = minutesOf(to) <= minutesOf(from) ? DAY : 0;
      const span = {
        from: real(zone, midnight + minutesOf(from) * MINUTE),
        to: real(zone, midnight + late + minutesOf(to) * MINUTE),
      };
      if (held && span.from <= held.to) held.to = Math.max(held.to, span.to);
      else {
        if (held && held.to > now) yield held;
        held = span;
      }
    }
    // Open day and night: there is no closing time to look for.
    if (held && held.to > now + 9 * DAY) {
      yield { from: held.from, to: Infinity };
      return;
    }
  }
  if (held && held.to > now) yield held;
}

/** Closed by hand, and until when. A pause with an end is over by itself. */
function pauseNow(shop: Shop, now: number) {
  const until = shop.pause?.until?.getTime();
  const set = shop.pause?.kind && (until === undefined || until > now) ? shop.pause : null;
  if (!shop.open) return { kind: set?.kind ?? ('closed' as const), until: null, note: set?.note ?? null };
  return set?.kind ? { kind: set.kind, until: until ?? null, note: set.note ?? null } : null;
}
const isUp = (shop: Shop) => shop.status === 'active';

/** Whether the shop is open at that moment, going by its hours and any pause. */
export function isOpenAt(shop: Shop, at: Date, now = new Date()): boolean {
  const [when, from] = [at.getTime(), now.getTime()];
  if (!isUp(shop)) return false;
  const pause = pauseNow(shop, from);
  if (pause && (pause.until === null || when < pause.until)) return false;
  for (const span of spans(shop, from, Math.max(2, Math.ceil((when - from) / DAY) + 2)))
    if (when < span.to) return when >= span.from;
  return false;
}

export function availabilityOf(shop: Shop, rules: Rules, at = new Date()): Availability {
  const now = at.getTime();
  const zone = zoneOf(shop);
  const show = (ms: number) => momentOf(zone, ms, now);
  const shut = { accepting: false, cause: null, note: null, closes: null, opens: null, changesAt: null };
  if (!isUp(shop)) return { ...shut, status: 'suspended' };
  const pause = pauseNow(shop, now);
  if (pause) {
    let opens: number | null = null;
    if (pause.until !== null)
      for (const span of spans(shop, now))
        if (span.to > pause.until) {
          opens = Math.max(span.from, pause.until);
          break;
        }
    return {
      ...shut,
      status: pause.kind === 'paused' ? 'paused' : 'closed',
      cause: pause.kind,
      note: pause.note,
      opens: opens === null ? null : show(opens),
      changesAt: opens === null ? null : new Date(opens).toISOString(),
    };
  }
  const special = shop.specialDays.find((d) => d.date === dateOf(wall(zone, now)));
  const { value: next } = spans(shop, now).next() as { value: Span | undefined };
  if (!next || next.from > now)
    return {
      ...shut,
      status: 'closed',
      cause: special && !special.periods.length ? 'special_day' : null,
      note: (special && !special.periods.length && special.name) || null,
      opens: next ? show(next.from) : null,
      changesAt: next ? new Date(next.from).toISOString() : null,
    };
  const soon = next.to - rules.closingSoonMinutes * MINUTE;
  const always = next.to === Infinity;
  return {
    status: now >= soon ? 'closing_soon' : 'open',
    accepting: true,
    cause: null,
    note: null,
    closes: always ? null : show(next.to),
    opens: null,
    changesAt: always ? null : new Date(now >= soon ? next.to : soon).toISOString(),
  };
}

const upcoming = (shop: Shop, now: number): SpecialDay[] => {
  const today = dateOf(wall(zoneOf(shop), now));
  return shop.specialDays.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
};
/** Whether this shop takes orders for later. Both KIOSK and the shop have to want it. */
export const takesScheduled = (shop: Pick<Shop, 'takesScheduled'>, rules: Rules) =>
  rules.scheduledOrders && shop.takesScheduled;

export function hoursForCustomer(shop: Shop, rules: Rules, at = new Date()): z.input<typeof customerHours> {
  const now = at.getTime();
  const state = availabilityOf(shop, rules, at);
  // Closed by hand means closed: nothing for later either, until it opens again.
  const later = takesScheduled(shop, rules) && isUp(shop) && !pauseNow(shop, now);
  const bookable: { from: string; to: string; offset: number }[] = [];
  if (later) {
    const end = now + 6 * DAY;
    for (const span of spans(shop, now, 8)) {
      const [from, to] = [Math.max(span.from, now), Math.min(span.to, end)];
      if (from >= end) break;
      if (to > from)
        bookable.push({
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          offset: offsetAt(zoneOf(shop), from),
        });
    }
  }
  return {
    ...state,
    // What went wrong at the shop is for the shop and KIOSK.
    cause: state.cause === 'emergency' ? 'closed' : state.cause,
    week: weekOf(shop),
    specialDays: upcoming(shop, now).slice(0, 10),
    takesScheduled: later,
    bookable,
  };
}

export function hoursForShop(shop: Shop, rules: Rules, at = new Date()): z.input<typeof shopHoursResponse> {
  const now = at.getTime();
  const zone = zoneOf(shop);
  const pause = pauseNow(shop, now);
  const extra = shop.openUntil && shop.openUntil > at ? shop.openUntil.getTime() : null;
  return {
    ...availabilityOf(shop, rules, at),
    week: weekOf(shop),
    specialDays: upcoming(shop, now),
    takesScheduled: shop.takesScheduled,
    schedulingAllowed: rules.scheduledOrders,
    timezone: zone,
    today: dateOf(wall(zone, now)),
    pause: pause && { ...pause, until: pause.until === null ? null : momentOf(zone, pause.until, now) },
    extraUntil: extra === null ? null : momentOf(zone, extra, now),
    maxExtraMinutes: rules.maxExtraHours * 60,
  };
}

// ---- Orders ----

/** Whether it sends deliveries out at that moment, on the shop's own clock. */
export function deliversAt(
  shop: Pick<BusinessDoc, 'country' | 'timezone' | 'deliveryHours'>,
  at: Date,
): boolean {
  const { from, to } = shop.deliveryHours ?? {};
  if (!from || !to) return true;
  const shown = new Date(wall(zoneOf(shop), at.getTime())).toISOString().slice(11, 16);
  return from < to ? shown >= from && shown < to : shown >= from || shown < to;
}

/** The first moment from then on that the shop is open and, for a delivery, sending things out. */
export function firstOpen(shop: BusinessDoc, from: Date, delivery: boolean): Date | undefined {
  const pause = pauseNow(shop, Date.now());
  if (pause && pause.until === null) return undefined;
  const start = Math.max(from.getTime(), pause?.until ?? 0);
  for (const span of spans(shop, start))
    for (let at = Math.max(start, span.from); at < Math.min(span.to, start + LOOK * DAY); at += 15 * MINUTE)
      if (!delivery || deliversAt(shop, new Date(at))) return new Date(at);
  return undefined;
}

/**
 * Refuses an order the shop couldn't take. Asked while the order is priced, again with the shop's row held just before
 * the order is written, and again before money is asked for. The time is always the server's.
 */
export function checkOpen(
  shop: BusinessDoc,
  rules: Rules,
  { scheduledFor, madeToOrder = false }: { scheduledFor?: Date | undefined; madeToOrder?: boolean },
  now = new Date(),
): void {
  const state = availabilityOf(shop, rules, now);
  if (state.status === 'suspended')
    throw new ApiError(409, 'NOT_TRADING', `${shop.name} isn’t taking orders on KIOSK.`);
  const again = state.opens ? ` It opens ${momentText(state.opens)}.` : '';
  const refuse = () =>
    new ApiError(
      409,
      state.status === 'paused' ? 'PAUSED' : 'CLOSED',
      state.status === 'paused'
        ? `${shop.name} has paused orders for now.${again}`
        : `${shop.name} is closed.${again}`,
    );
  // Somebody at the shop closed it, so it takes nothing, also not for later.
  if (!scheduledFor || pauseNow(shop, now.getTime())) {
    if (!state.accepting) throw refuse();
    return;
  }
  // Something made to order is always for later. Its shop is still asked while it is open.
  if (!takesScheduled(shop, rules)) {
    if (!state.accepting) throw refuse();
    if (!madeToOrder)
      throw new ApiError(409, 'NO_SCHEDULING', `${shop.name} doesn’t take orders for later. Order for now.`);
  }
  if (!isOpenAt(shop, scheduledFor, now))
    throw new ApiError(409, 'CLOSED', `${shop.name} is closed at that time.${again} Choose another time.`);
}

/** The same, for an order that exists but hasn't been paid for. What the shop accepted already goes on. */
export async function checkStillOpen(order: {
  businessId: string;
  status: string;
  scheduledFor?: Date | undefined;
  items: { madeToOrder?: boolean | undefined }[];
}): Promise<void> {
  if (order.status !== 'pending') return;
  const [shop, rules] = await Promise.all([
    Business.findById(order.businessId).orFail(),
    configAt('opening'),
  ]);
  checkOpen(shop, rules, {
    scheduledFor: order.scheduledFor,
    madeToOrder: order.items.some((i) => i.madeToOrder),
  });
}

// ---- Changing it ----

type Who = { by: string; byKind: 'business' | 'staff' };
type Kind = (typeof HOUR_CHANGES)[number];
const KIND_TEXT: Record<(typeof PAUSE_KINDS)[number], string> = {
  paused: 'Paused',
  closed: 'Closed for now',
  emergency: 'Emergency closure',
};
const timesText = (periods: readonly Period[]) =>
  periods.map((p) => `${p.from}–${p.to}`).join(', ') || 'closed';
export const weekText = (shop: Pick<Shop, 'week' | 'opensAt' | 'closesAt'>) =>
  weekOf(shop)
    .map(({ day, periods }) => `${DAYS[day]} ${timesText(periods)}`)
    .join('; ');
const specialText = (days: readonly SpecialDay[]) =>
  days.map((d) => `${d.date}${d.name ? ` (${d.name})` : ''} ${timesText(d.periods)}`).join('; ') || 'none';
function stateText(shop: Shop, now: Date): string {
  const pause = pauseNow(shop, now.getTime());
  const until = (at: number | null) =>
    at === null ? 'until it is opened again' : `until ${new Date(at).toISOString()}`;
  if (pause) return `${KIND_TEXT[pause.kind]} ${until(pause.until)}${pause.note ? `: ${pause.note}` : ''}`;
  if (shop.openUntil && shop.openUntil > now)
    return `Open outside its hours ${until(shop.openUntil.getTime())}`;
  return 'Follows its hours';
}

async function change(
  businessId: string,
  who: Who,
  update: (
    shop: BusinessDoc,
    now: Date,
  ) => Promise<{
    set?: NonNullable<Update<typeof businesses>['$set']>;
    unset?: NonNullable<Update<typeof businesses>['$unset']>;
    notes: { kind: Kind; before: string; after: (next: BusinessDoc) => string }[];
  }>,
  tx?: Tx,
): Promise<BusinessDoc> {
  const run = async (session: Tx) => {
    // Held, so an order being written waits, and then sees what was decided here.
    const shop = await Business.findOne({ id: businessId }).session(session).forUpdate().orFail();
    // A business can't lift what KIOSK decided.
    if (who.byKind === 'business' && !isUp(shop))
      throw new ApiError(
        409,
        'NOT_ACTIVE',
        'This business can’t take orders at the moment. Contact KIOSK support.',
      );
    const { set, unset, notes } = await update(shop, new Date());
    const next = await Business.findOneAndUpdate(
      { id: businessId },
      { ...(set && { $set: set }), ...(unset && { $unset: unset }) },
      { session },
    ).orFail();
    const rows = notes
      .map(({ after, ...n }) => ({ ...n, businessId, ...who, after: after(next) }))
      .filter((n) => n.before !== n.after);
    if (rows.length) await ShopHourChange.create(rows, { session });
    return next;
  };
  return tx ? run(tx) : transaction(run);
}

export const setHours = (businessId: string, body: z.output<typeof setHoursBody>, who: Who) =>
  change(businessId, who, async (shop) => {
    const periods = body.week?.flatMap((d) => d.periods) ?? [];
    const plain = (value: boolean) => (value ? 'Takes orders for later' : 'Only takes orders for now');
    return {
      set: {
        ...(body.week && {
          week: body.week.filter((d) => d.periods.length),
          // The earliest and latest of the week, for whatever only knows one time.
          opensAt: periods.map((p) => p.from).sort()[0]!,
          closesAt: periods
            .map((p) => p.to)
            .sort()
            .at(-1)!,
        }),
        ...(body.specialDays && { specialDays: body.specialDays }),
        ...(body.takesScheduled !== undefined && { takesScheduled: body.takesScheduled }),
      },
      notes: [
        { kind: 'week', before: weekText(shop), after: weekText },
        {
          kind: 'special_days',
          before: specialText(shop.specialDays),
          after: (next) => specialText(next.specialDays),
        },
        {
          kind: 'scheduling',
          before: plain(shop.takesScheduled),
          after: (next) => plain(next.takesScheduled),
        },
      ],
    };
  });

/** Stops new orders. Ones already placed carry on. */
export const pauseShop = (businessId: string, body: z.output<typeof pauseBody>, who: Who) =>
  change(businessId, who, async (shop, now) => {
    let until = body.minutes ? new Date(now.getTime() + body.minutes * MINUTE) : undefined;
    if (body.untilNextOpening) {
      for (const span of spans({ ...shop, openUntil: undefined }, now.getTime()))
        if (span.from > now.getTime()) {
          until = new Date(span.from);
          break;
        }
      if (!until)
        throw new ApiError(
          409,
          'NO_NEXT_OPENING',
          'There’s no next opening in your hours. Choose how long instead.',
        );
    }
    return {
      set: {
        open: Boolean(until),
        'pause.kind': body.kind,
        'pause.since': now,
        ...(until && { 'pause.until': until }),
        ...(body.note && { 'pause.note': body.note }),
      },
      unset: {
        openUntil: 1,
        ...(!until && { 'pause.until': 1 }),
        ...(!body.note && { 'pause.note': 1 }),
      },
      notes: [{ kind: 'paused', before: stateText(shop, now), after: (next) => stateText(next, now) }],
    };
  });

/** Ends a pause. Outside its hours the shop also opens for as long as was asked. */
export const reopenShop = (businessId: string, body: z.output<typeof reopenBody>, who: Who) =>
  change(businessId, who, async (shop, now) => {
    const rules = await configAt('opening');
    if ((body.minutes ?? 0) > rules.maxExtraHours * 60)
      throw new ApiError(
        400,
        'TOO_LONG',
        `A shop can open for up to ${rules.maxExtraHours} hours outside its hours.`,
      );
    const usual = isOpenAt({ ...shop, open: true, pause: undefined, openUntil: undefined }, now, now);
    const extra = !usual && body.minutes ? new Date(now.getTime() + body.minutes * MINUTE) : undefined;
    return {
      set: { open: true, ...(extra && { openUntil: extra }) },
      unset: { pause: 1, ...(!extra && { openUntil: 1 }) },
      notes: [{ kind: 'reopened', before: stateText(shop, now), after: (next) => stateText(next, now) }],
    };
  });

export const setTimezone = (businessId: string, timezone: string, who: Who, tx: Tx) =>
  change(
    businessId,
    who,
    async (shop) => ({
      set: { timezone },
      notes: [{ kind: 'timezone', before: zoneOf(shop), after: zoneOf }],
    }),
    tx,
  );
