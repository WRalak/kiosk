import { ESTATES, type Estate } from '@kiosk/shared-types';
import type { ConfigOf } from '@kiosk/validation';

/** A percentage of whole shillings, rounded to the nearest shilling using integers only. */
export const percentOf = (shillings: number, pct: number) =>
  Math.floor((shillings * Math.round(pct * 100) + 5000) / 10_000);

export function distanceKm(from: readonly number[], to: readonly number[]): number {
  const rad = Math.PI / 180;
  const dLat = (to[1]! - from[1]!) * rad;
  const dLng = (to[0]! - from[0]!) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(from[1]! * rad) * Math.cos(to[1]! * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export interface DeliveryPrice {
  fee: number;
  /** The part of the fee added by surge pricing, so it can be shown. */
  surge: number;
}

/** Null when it is too far to deliver. */
export function deliveryPrice(
  config: ConfigOf<'delivery'>,
  trip: { km: number; from?: string | undefined; to?: string | undefined; zoneFee: number },
): DeliveryPrice | null {
  if (trip.km > config.maxKm) return null;
  let base = config.zoneFees[trip.from as Estate] ?? trip.zoneFee;
  if (config.mode === 'distance') {
    const last = config.bands.at(-1)!;
    base =
      config.bands.find((b) => trip.km <= b.upToKm)?.fee ??
      last.fee + Math.ceil(trip.km - last.upToKm) * config.perKmBeyond;
  }
  const extra = config.zoneExtra[trip.to as keyof typeof config.zoneExtra] ?? 0;
  const before = Math.max(config.minimumFee, base + extra);
  const { on, percent: pct, maxPercent } = config.surge;
  const surge = on ? percentOf(before, Math.min(pct, maxPercent)) : 0;
  return { fee: before + surge, surge };
}

export function serviceFee(config: ConfigOf<'serviceFee'>, subtotal: number): number {
  if (config.waived) return 0;
  return config.bands.find((b) => b.upTo === null || subtotal <= b.upTo)!.fee;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Kenya has no daylight saving, so its clock is always UTC+3. */
export const kenyaMinutes = (at: Date) => (at.getUTCHours() * 60 + at.getUTCMinutes() + 180) % 1440;
const within = (at: Date, from: string, to: string) => {
  const [now, start, end] = [kenyaMinutes(at), minutesOf(from), minutesOf(to)];
  return start <= end ? now >= start && now < end : now >= start || now < end;
};

export interface RiderPayLine {
  label: string;
  amount: number;
}

export interface RiderDrop {
  estate: string;
  /** From the shop, or from the drop before it. */
  km: number;
  /** How many items are in the order. */
  items: number;
  failed?: boolean;
  cancelled?: boolean;
}

/** The first delivery of a trip, by distance. */
export function firstDropPay({ firstDrop }: ConfigOf<'riderPay'>, km: number): number {
  const last = firstDrop.bands.at(-1)!;
  const pay =
    firstDrop.bands.find((b) => km <= b.upToKm)?.pay ??
    last.pay + Math.ceil(km - last.upToKm) * firstDrop.perKmBeyond;
  return Math.max(firstDrop.minimum, pay);
}

/** What a rider earns for a job. It never looks at what the customer paid for delivery. */
export function riderPay(
  config: ConfigOf<'riderPay'>,
  job: { drops: RiderDrop[]; at: Date; waitMinutes?: number },
): { total: number; lines: RiderPayLine[] } {
  const lines: RiderPayLine[] = [];
  const add = (label: string, value: number) => value > 0 && lines.push({ label, amount: value });
  const done: RiderDrop[] = [];
  // The way to a door nobody opened still had to be ridden, so it counts towards the next delivery.
  let ridden = 0;
  for (const d of job.drops) {
    if (d.cancelled) continue;
    ridden = Math.round((ridden + d.km) * 10) / 10;
    if (d.failed) continue;
    done.push({ ...d, km: ridden });
    ridden = 0;
  }
  const failed = job.drops.filter((d) => d.failed).length;
  const cancelled = job.drops.filter((d) => d.cancelled).length;
  const [first, ...extra] = done;
  if (first) add('First drop', firstDropPay(config, first.km));
  const rule = config.extraDrop;
  const sum = (of: (d: RiderDrop) => number) => extra.reduce((n, d) => n + of(d), 0);
  add('Extra drops', rule.base * extra.length);
  add(
    'Extra drops: distance',
    sum((d) => Math.ceil(Math.max(0, d.km - rule.includedKm)) * rule.perKm),
  );
  add(
    'Extra drops: large orders',
    sum((d) => Math.min(rule.maxForItems, Math.max(0, d.items - rule.includedItems) * rule.perExtraItem)),
  );
  add('Failed deliveries', config.failedDrop * failed);
  add('Cancelled after you accepted', config.cancelled * cancelled);
  add(
    'Area bonus',
    done.reduce((sum, d) => sum + (config.zoneBonus[d.estate as keyof typeof config.zoneBonus] ?? 0), 0),
  );
  const peak = config.peak.find((p) => within(job.at, p.from, p.to));
  if (peak) add('Peak time', peak.bonusPerDrop * done.length);
  add('Waiting', Math.max(0, (job.waitMinutes ?? 0) - config.freeWaitMinutes) * config.perWaitMinute);
  return { total: lines.reduce((sum, l) => sum + l.amount, 0), lines };
}

export interface DeliveryEconomics {
  /** What the customer is charged for delivery, before any promotion. */
  fee: number;
  riderPay: number;
  processing: number;
  operating: number;
  /** Fee less the three costs. Negative means KIOSK loses money on the delivery. */
  margin: number;
  /** What a subsidy must add for the delivery to earn the minimum. 0 when it earns enough alone. */
  shortfall: number;
}

/** What KIOSK makes on one delivery by its own riders. */
export function deliveryEconomics(
  config: { costs: ConfigOf<'costs'>; deliveryMargin: ConfigOf<'deliveryMargin'> },
  trip: { fee: number; riderPay: number; km: number; mpesa: boolean },
): DeliveryEconomics {
  const { costs, deliveryMargin } = config;
  // Rounded up, so a cost is never hidden by rounding.
  const collection = trip.mpesa ? (trip.fee * costs.collectionPercent) / 100 : 0;
  const processing = Math.ceil(
    Math.round((collection + costs.payoutFee / costs.deliveriesPerPayout) * 1e6) / 1e6,
  );
  const operating = costs.operatingPerDelivery + Math.ceil(trip.km) * costs.operatingPerKm;
  const margin = trip.fee - trip.riderPay - processing - operating;
  return {
    fee: trip.fee,
    riderPay: trip.riderPay,
    processing,
    operating,
    margin,
    shortfall: Math.max(0, deliveryMargin.minimumMargin - margin),
  };
}

/** Whether the budget, after what it has already paid this period, would cover a delivery this far short. */
export const subsidyCovers = (
  { subsidy }: ConfigOf<'deliveryMargin'>,
  used: number,
  shortfall: number,
): boolean =>
  shortfall === 0 || (subsidy.on && shortfall <= subsidy.maxPerOrder && used + shortfall <= subsidy.budget);

/** The settings that together decide whether a delivery makes money. */
export const MARGIN_KEYS = ['delivery', 'riderPay', 'costs', 'deliveryMargin'] as const;
export type MarginConfigs = { [K in (typeof MARGIN_KEYS)[number]]: ConfigOf<K> };

export interface MarginRow extends DeliveryEconomics {
  label: string;
  /** The distance in this row that earns least, which is the one shown. */
  km: number;
}

/**
 * What one delivery earns at every distance KIOSK serves, for a set of prices that may not be saved yet.
 * Each row is its worst case: one order on the trip, paid by M-Pesa, with no surge.
 */
export function marginTable(
  configs: MarginConfigs,
  zones: { estate: string; fee: number }[] = [],
): MarginRow[] {
  const { delivery, riderPay: pay } = configs;
  const edges = [...delivery.bands, ...pay.firstDrop.bands].map((b) => b.upToKm);
  const stops = [...new Set(edges.filter((km) => km < delivery.maxKm)), delivery.maxKm].sort((a, b) => a - b);
  const worst = (
    label: string,
    trip: { from?: string; to?: string; zoneFee?: number; free?: boolean; bonus?: number },
  ) =>
    stops.map((to, i): MarginRow => {
      const start = i ? stops[i - 1]! : 0;
      // Prices only step at a band or a whole kilometre past one, so these distances cover every case.
      const at = new Set([to]);
      for (const edge of edges) for (let km = edge + 1; km < to; km++) if (km > start) at.add(km);
      for (let km = Math.floor(start) + 1; km < to; km++) at.add(km);
      const rows = [...at].map((km): MarginRow => {
        const fee = trip.free
          ? 0
          : deliveryPrice(
              { ...delivery, surge: { ...delivery.surge, on: false } },
              { km, from: trip.from, to: trip.to, zoneFee: trip.zoneFee ?? 0 },
            )!.fee;
        const bonus = pay.zoneBonus[trip.to as Estate] ?? 0;
        const rider = firstDropPay(pay, km) + bonus + (trip.bonus ?? 0);
        return { label: '', km, ...deliveryEconomics(configs, { fee, riderPay: rider, km, mpesa: true }) };
      });
      const least = rows.reduce((a, b) => (b.margin < a.margin ? b : a));
      return { ...least, label: `${label}${start} to ${to} km` };
    });
  const least = (rows: MarginRow[]) => rows.reduce((a, b) => (b.margin < a.margin ? b : a));
  const special = ESTATES.filter((e) => delivery.zoneExtra[e] || pay.zoneBonus[e]);
  const peak = Math.max(0, ...pay.peak.map((p) => p.bonusPerDrop));
  const base =
    delivery.mode === 'distance'
      ? worst('', {})
      : zones.map((z) => least(worst(`From ${z.estate}, `, { from: z.estate, zoneFee: z.fee })));
  // Zone prices already differ by estate, so the smallest one stands for the rest.
  const lowest = zones.reduce<{ estate: string; fee: number } | undefined>(
    (a, b) =>
      !a ||
      (delivery.zoneFees[b.estate as Estate] ?? b.fee) < (delivery.zoneFees[a.estate as Estate] ?? a.fee)
        ? b
        : a,
    undefined,
  );
  return [
    ...base,
    ...special.map((to) =>
      least(worst(`To ${to}, `, { to, from: lowest?.estate ?? '', zoneFee: lowest?.fee ?? 0 })),
    ),
    ...(peak
      ? [
          least(
            worst('At peak times, ', { bonus: peak, from: lowest?.estate ?? '', zoneFee: lowest?.fee ?? 0 }),
          ),
        ]
      : []),
    ...(delivery.freeOver
      ? [least(worst(`Free delivery over KSh ${delivery.freeOver}, `, { free: true }))]
      : []),
  ];
}
