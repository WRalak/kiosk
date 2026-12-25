import { PAYMENT_LABELS, type PaymentMethod } from '@kiosk/shared-types';
import { aheadBy, distanceKm, localTime, maskPhone } from '@kiosk/utilities';
import type {
  adminBusinessBoard,
  adminCustomerBoard,
  AdminFinanceNow,
  adminRiderBoard,
  AdminRiderNow,
  adminSalesBoard,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { z } from 'zod';
import { notFound } from '../http/errors';
import { addUp, localDay, rows } from '../database/model';
import * as t from '../models';
import { Counter } from '../models/commerce';
import { Job } from '../models/delivery';
import { LedgerEntry, PAID_FROM, Payout } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { dayStart, REAL, sumOf } from './finance';
import { activeJob, dueAt, LATE_AFTER } from './jobs';
import { balance, trialBalance } from './ledger';
import { activeCustomer, lateOrders, openShops } from './now';
import { TURNED_AWAY } from './orders';
import { UNMATCHED } from './payouts';
import { profitabilityOf, type Range } from './reports';
import { DETOUR, trackingOf } from './tracking';
import { centres } from './zones';

const DAY = 86_400_000;
const REAL_ORDER = { review: { $ne: true } };
const o = t.orders;
const n = sql`count(*)`;
/** Fewer orders than this say nothing about a shop. */
const LEAST = 5;
const last = (days: number, now = new Date()) => dayStart(days - 1, now);
const DELIVERED = sql`${o.status} = 'delivered'`;
const SALES = {
  orders: n,
  delivered: sql`count(*) filter (where ${DELIVERED})`,
  gmv: addUp(o.subtotal, DELIVERED),
};
const named = async (ids: string[]) => {
  const found = await Rider.find({ id: { $in: ids } });
  const people = await Account.find({ id: { $in: found.map((r) => r.accountId) } }).select('name');
  return (id: string | undefined) =>
    people.find((p) => p.id === found.find((r) => r.id === id)?.accountId)?.name || 'No name';
};
async function lateRows(found: OrderDoc[]) {
  const shops = await Business.find({ id: { $in: found.map((x) => x.businessId) } }).select('name');
  return found.map((x) => ({
    id: x.id,
    number: x.number,
    business: shops.find((b) => b.id === x.businessId)?.name ?? '',
    status: x.status,
    dueAt: dueAt(x).toISOString(),
  }));
}

/** Today, this week from Monday, and this month from the 1st, on the country's own clock. */
export function calendar(now = new Date()): { today: Range; week: Range; month: Range } {
  const local = localTime(now);
  return {
    today: { from: dayStart(0, now), to: now },
    week: { from: dayStart((local.getUTCDay() + 6) % 7, now), to: now },
    month: {
      from: new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - aheadBy()),
      to: now,
    },
  };
}
const KEYS = ['today', 'week', 'month'] as const;
type Periods = Record<(typeof KEYS)[number], number>;

/** The company's money. What belongs to shops, riders and customers is never added to what KIOSK earned. */
export async function financeNow(now = new Date()): Promise<AdminFinanceNow> {
  const range = calendar(now);
  // The end is not included, so a moment later takes in what was booked just now.
  const until = new Date(now.getTime() + 1);
  const each = async <T>(work: (r: Range) => Promise<T>) => {
    const [today, week, month] = await Promise.all(KEYS.map((k) => work({ from: range[k].from, to: until })));
    return { today: today!, week: week!, month: month! };
  };
  const moved = (r: Range, match: object) =>
    LedgerEntry.totals<{ debit: string; who: 'business' | 'rider' | 'other'; amount: number }>(
      {
        debit: sql`${t.ledgerEntries.debit}`,
        who: sql`case when ${t.ledgerEntries.businessId} is not null then 'business' when ${t.ledgerEntries.riderId} is not null then 'rider' else 'other' end`,
        amount: addUp(t.ledgerEntries.amount),
      },
      { ...REAL, ...match, at: { $gte: r.from, $lt: r.to } },
      sql`group by 1, 2`,
    );
  const count = { $in: ['failed', 'unknown'] as ('failed' | 'unknown')[] };
  const [
    profit,
    paid,
    out,
    book,
    owed,
    waiting,
    unmatched,
    unmatchedMoney,
    refunds,
    toApprove,
    failed,
    marks,
  ] = await Promise.all([
    each((r) => profitabilityOf({}, r)),
    each((r) => moved(r, { type: 'customer_payment' })),
    each((r) => moved(r, { type: 'payout', debit: 'payouts_in_transit', credit: { $in: [...PAID_FROM] } })),
    trialBalance(REAL),
    Promise.all(
      (
        [
          'business_payable',
          'rider_payable',
          'payouts_in_transit',
          'refunds_payable',
          'customer_credit',
        ] as const
      ).map((a) => balance(a, REAL)),
    ),
    Payment.count({ ...REAL, status: 'pending' }),
    Payment.count(UNMATCHED),
    balance('unmatched_receipts', REAL),
    Refund.count({ status: 'requested' }),
    Payout.count({ status: 'waiting' }),
    Payout.count({ status: count }),
    Counter.find({ id: { $in: ['ledger-problems', 'beat:reconcile'] } }),
  ]);
  const of = (pick: (p: (typeof profit)['today']) => number): Periods => ({
    today: pick(profit.today),
    week: pick(profit.week),
    month: pick(profit.month),
  });
  const total = (list: typeof paid, only: (row: (typeof paid)['today'][number]) => boolean): Periods => {
    const sum = (k: (typeof KEYS)[number]) =>
      list[k].filter(only).reduce((all, row) => all + Number(row.amount), 0);
    return { today: sum('today'), week: sum('week'), month: sum('month') };
  };
  /** Cash is with a rider, or with the shop when its own staff delivered. */
  const CASH = ['rider_cash', 'business_payable'];
  const shown = ['mpesa', 'airtel'];
  const others = [...new Set(KEYS.flatMap((k) => paid[k].map((r) => r.debit)))].filter(
    (d) => !CASH.includes(d) && !shown.includes(d),
  );
  const label = (key: string) =>
    PAYMENT_LABELS[key as PaymentMethod] ?? (key === 'paystack' ? 'Paystack (cards and bank)' : key);
  return {
    at: now.toISOString(),
    gmv: of((p) => p.gmv),
    orders: of((p) => p.completedOrders),
    own: {
      commission: of((p) => p.commission),
      serviceFees: of((p) => p.serviceFees),
      otherIncome: of((p) => p.advertising + p.subscriptions),
      deliveryFees: of((p) => p.deliveryFees),
      riderPay: of((p) => p.riderPayments),
      deliveryMargin: of((p) => p.deliveryMargin),
      processing: of((p) => p.processing),
      givenAway: of((p) => p.promotions + p.referrals + p.loyalty + p.refundLosses),
      netRevenue: of((p) => p.netRevenue),
      expenses: of((p) => p.operatingExpenses),
      result: of((p) => p.operatingProfit),
    },
    collected: [
      ...[...shown, ...others].map((key) => ({
        key,
        label: label(key),
        amounts: total(paid, (r) => r.debit === key),
      })),
      { key: 'cash', label: 'Cash', amounts: total(paid, (r) => CASH.includes(r.debit)) },
    ],
    sent: {
      businesses: total(out, (r) => r.who === 'business'),
      riders: total(out, (r) => r.who === 'rider'),
      refunds: total(out, (r) => r.who === 'other'),
    },
    owed: {
      businesses: owed[0]!,
      riders: owed[1]!,
      onTheWay: owed[2]!,
      refunds: owed[3]!,
      credit: owed[4]!,
      unmatched: unmatchedMoney,
    },
    held: book.accounts
      .filter((a) => a.kind === 'asset')
      .map((a) => ({
        key: a.account,
        label:
          a.account === 'rider_cash'
            ? 'Cash riders are holding'
            : a.account === 'bank'
              ? 'Bank account'
              : label(a.account),
        amount: a.balance,
      })),
    checks: {
      balanced: book.balanced,
      ledgerProblems: marks.find((m) => m.id === 'ledger-problems')?.value ?? 0,
      checkedAt: (() => {
        const at = marks.find((m) => m.id === 'beat:reconcile')?.value;
        return at ? new Date(at).toISOString() : null;
      })(),
      paymentsWaiting: waiting,
      unmatched,
      refundsToDecide: refunds,
      payoutsToApprove: toApprove,
      payoutsFailed: failed,
    },
  };
}

export async function businessBoard(days: number): Promise<z.input<typeof adminBusinessBoard>> {
  const now = new Date();
  const real = { review: false };
  const recent = { ...REAL_ORDER, createdAt: { $gte: last(days, now) } };
  const [registered, verified, open, waiting, suspended, [selling], late, found] = await Promise.all([
    Business.count(real),
    Business.count({ ...real, status: 'active' }),
    openShops(now).then((ids) => ids.length),
    Business.count({ ...real, status: 'pending' }),
    Business.count({ ...real, status: 'suspended' }),
    Order.totals<{ n: number }>(
      { n: sql`count(distinct ${o.businessId})` },
      { ...REAL_ORDER, createdAt: { $gte: dayStart(0, now) } },
    ),
    lateOrders(now).then(lateRows),
    Order.totals<{
      id: string;
      orders: number;
      delivered: number;
      gmv: number;
      cancelled: number;
      complaints: number;
    }>(
      {
        id: sql`${o.businessId}`,
        ...SALES,
        cancelled: sql`count(*) filter (where ${TURNED_AWAY})`,
        complaints: sql`count(*) filter (where exists (select 1 from ${t.refunds} where ${t.refunds.orderId} = ${o.id} and ${t.refunds.kind} = 'complaint')
          or exists (select 1 from ${t.tickets} where ${t.tickets.orderId} = ${o.id} and ${t.tickets.kind} = 'dispute'))`,
      },
      recent,
      sql`group by 1`,
    ),
  ]);
  const best = found
    .filter((x) => x.delivered)
    .sort((a, b) => b.gmv - a.gmv)
    .slice(0, 10);
  const cancels = found
    .filter((x) => x.orders >= LEAST && x.cancelled)
    .sort((a, b) => b.cancelled / b.orders - a.cancelled / a.orders)
    .slice(0, 10);
  const complaints = found
    .filter((x) => x.complaints)
    .sort((a, b) => b.complaints - a.complaints)
    .slice(0, 10);
  const shops = await Business.find({
    id: { $in: [...best, ...cancels, ...complaints].map((x) => x.id) },
  }).select('name category');
  const shop = (id: string) => shops.find((b) => b.id === id)!;
  return {
    days,
    registered,
    verified,
    open,
    closed: verified - open,
    waiting,
    suspended,
    sellingToday: selling!.n,
    late,
    best: best.map((x) => ({
      id: x.id,
      name: shop(x.id).name,
      category: shop(x.id).category,
      orders: x.orders,
      delivered: x.delivered,
      sales: x.gmv,
    })),
    cancels: cancels.map((x) => ({
      id: x.id,
      name: shop(x.id).name,
      orders: x.orders,
      cancelled: x.cancelled,
    })),
    least: LEAST,
    complaints: complaints.map((x) => ({
      id: x.id,
      name: shop(x.id).name,
      complaints: x.complaints,
      orders: x.orders,
    })),
  };
}

export async function riderBoard(days: number): Promise<z.input<typeof adminRiderBoard>> {
  const now = new Date();
  const today = { $gte: dayStart(0, now) };
  const since = { $gte: last(days, now) };
  const approved = await RoleGrant.find({ role: 'rider', status: 'approved' }).distinct('riderId');
  const inWork = { id: { $in: approved }, suspended: false };
  const [
    registered,
    available,
    delivering,
    deliveredToday,
    failedToday,
    failed,
    earnedToday,
    earned,
    owed,
    [payouts],
    late,
    drops,
    trips,
    pay,
  ] = await Promise.all([
    Rider.count({}),
    Rider.count({ ...inWork, status: 'online' }),
    Rider.count({ ...inWork, status: 'on_delivery' }),
    Order.count({ ...REAL_ORDER, riderId: { $exists: true }, status: 'delivered', deliveredAt: today }),
    Order.count({ ...REAL_ORDER, failReason: { $exists: true }, updatedAt: today }),
    Order.count({ ...REAL_ORDER, failReason: { $exists: true }, updatedAt: since }),
    sumOf({ type: 'rider_earning', at: today }),
    sumOf({ type: 'rider_earning', at: since }),
    balance('rider_payable', REAL),
    Payout.totals<{ count: number; amount: number }>(
      { count: n, amount: addUp(t.payouts.net) },
      { payeeType: 'rider', status: { $in: ['waiting', 'sending', 'unknown', 'failed'] } },
    ),
    lateOrders(now),
    Order.totals<{ id: string; delivered: number; failed: number; late: number }>(
      {
        id: sql`${o.riderId}`,
        delivered: SALES.delivered,
        failed: sql`count(${o.failReason})`,
        late: sql`count(*) filter (where ${o.deliveredAt} > coalesce(${o.scheduledFor}, ${o.createdAt}) + ${`${LATE_AFTER / 1000} seconds`}::interval)`,
      },
      { ...REAL_ORDER, riderId: { $exists: true }, createdAt: since },
      sql`group by 1 order by 2 desc limit 25`,
    ),
    Job.totals<{ id: string; minutes: number }>(
      {
        id: sql`${t.jobs.riderId}`,
        minutes: sql`(percentile_cont(0.5) within group (order by extract(epoch from ${t.jobs.finishedAt} - ${t.jobs.acceptedAt}) / 60))::float8`,
      },
      {
        review: false,
        status: 'completed',
        riderId: { $exists: true },
        acceptedAt: { $exists: true },
        finishedAt: since,
      },
      sql`group by 1`,
    ),
    LedgerEntry.totals<{ id: string; amount: number }>(
      { id: sql`${t.ledgerEntries.riderId}`, amount: addUp(t.ledgerEntries.amount) },
      { ...REAL, type: 'rider_earning', riderId: { $exists: true }, at: since },
      sql`group by 1`,
    ),
  ]);
  const withRider = late.filter((x) => x.riderId);
  const [name, people, list] = await Promise.all([
    named([...drops.map((d) => d.id), ...withRider.map((x) => x.riderId!)]),
    Rider.find({ id: { $in: drops.map((d) => d.id) } }),
    lateRows(withRider),
  ]);
  return {
    days,
    registered,
    verified: approved.length,
    online: available + delivering,
    available,
    delivering,
    offline: Math.max(0, approved.length - available - delivering),
    deliveredToday,
    failedToday,
    failed,
    earnedToday,
    earned,
    owed,
    payouts: { count: payouts!.count, amount: Number(payouts!.amount) },
    late: list.map((x, i) => ({ ...x, rider: name(withRider[i]!.riderId) })),
    riders: drops.map((d) => {
      const r = people.find((x) => x.id === d.id)!;
      const minutes = trips.find((x) => x.id === d.id)?.minutes;
      return {
        ...d,
        name: name(d.id),
        status: r.status,
        minutes: minutes === undefined ? null : Math.round(minutes),
        earned: Number(pay.find((x) => x.id === d.id)?.amount ?? 0),
        rating: r.rating ?? null,
      };
    }),
  };
}

export async function customerBoard(days: number): Promise<z.input<typeof adminCustomerBoard>> {
  const now = new Date();
  const from = last(days, now);
  const start = new Date(from.getTime() - days * DAY);
  const today = { $gte: dayStart(0, now) };
  const here = { deletion: { $exists: false } };
  const counted = {
    ...REAL_ORDER,
    status: { $nin: ['cancelled', 'rejected'] as ('cancelled' | 'rejected')[] },
  };
  const [
    total,
    joinedToday,
    joined,
    activeNow,
    [ordering],
    [placed],
    [people],
    [kept],
    complaints,
    refunds,
    join,
    order,
  ] = await Promise.all([
    Account.count(here),
    Account.count({ ...here, createdAt: today }),
    Account.count({ ...here, createdAt: { $gte: from } }),
    Account.count(activeCustomer(now)),
    Order.totals<{ n: number }>(
      { n: sql`count(distinct ${o.customerId})` },
      { ...REAL_ORDER, createdAt: today },
    ),
    Order.totals<{ orders: number; cancelled: number }>(
      { orders: n, cancelled: sql`count(*) filter (where ${o.status} in ('cancelled', 'rejected'))` },
      { ...REAL_ORDER, createdAt: { $gte: from } },
    ),
    rows<{ ordering: number; repeat: number }>(sql`
        select count(*)::int as ordering, (count(*) filter (where n > 1))::int as repeat from
          (select count(*) as n from ${o} where ${Order.where({ ...counted, createdAt: { $gte: from } })} group by ${o.customerId}) x`),
    rows<{ before: number; kept: number }>(sql`
        select count(*)::int as before, (count(*) filter (where again))::int as kept from
          (select bool_or(${o.createdAt} >= ${from}) as again from ${o}
            where ${Order.where({ ...counted, createdAt: { $gte: start } })}
            group by ${o.customerId} having min(${o.createdAt}) < ${from}) x`),
    Ticket.count({ status: 'open', role: 'customer' }),
    Refund.count({ status: 'requested' }),
    Account.totals<{ day: string; n: number }>(
      { day: localDay(t.accounts.createdAt), n },
      { ...here, createdAt: { $gte: from } },
      sql`group by 1`,
    ),
    Order.totals<{ day: string; n: number }>(
      { day: localDay(o.createdAt), n: sql`count(distinct ${o.customerId})` },
      { ...REAL_ORDER, createdAt: { $gte: from } },
      sql`group by 1`,
    ),
  ]);
  return {
    days,
    total,
    joinedToday,
    joined,
    activeNow,
    orderingToday: ordering!.n,
    ...people!,
    orders: placed!.orders,
    cancelled: placed!.cancelled,
    complaints,
    refundsWaiting: refunds,
    ...kept!,
    byDay: everyDay(from, days).map((day) => ({
      day,
      joined: join.find((x) => x.day === day)?.n ?? 0,
      ordering: order.find((x) => x.day === day)?.n ?? 0,
    })),
  };
}
/** Days with nothing in them are days too. */
const everyDay = (from: Date, days: number) =>
  Array.from({ length: days }, (_, i) =>
    localTime(new Date(from.getTime() + i * DAY + DAY / 2))
      .toISOString()
      .slice(0, 10),
  );

export async function salesBoard(days: number): Promise<z.input<typeof adminSalesBoard>> {
  const from = last(days);
  const recent = { ...REAL_ORDER, createdAt: { $gte: from } };
  type Sales = { orders: number; delivered: number; gmv: number };
  const shop = sql`(select ${t.businesses.category} from ${t.businesses} where ${t.businesses.id} = ${o.businessId})`;
  const [byDay, byCategory, byPayment, places, centre] = await Promise.all([
    Order.totals<Sales & { day: string }>({ day: localDay(o.createdAt), ...SALES }, recent, sql`group by 1`),
    Order.totals<Sales & { category: z.input<typeof adminSalesBoard>['byCategory'][number]['category'] }>(
      { category: shop, ...SALES },
      recent,
      sql`group by 1 order by 4 desc`,
    ),
    Order.totals<Sales & { method: PaymentMethod }>(
      { method: sql`${o.paymentMethod}`, ...SALES },
      recent,
      sql`group by 1 order by 4 desc`,
    ),
    Order.totals<
      Sales & { estate: string | null; failed: number; minutes: number | null; customers: number }
    >(
      {
        estate: sql`${o['address.estate']}`,
        ...SALES,
        failed: sql`count(${o.failReason})`,
        minutes: sql`(extract(epoch from avg(${o.deliveredAt} - ${o.createdAt}) filter (where ${o.scheduledFor} is null)) / 60)::float8`,
        customers: sql`count(distinct ${o.customerId})`,
      },
      recent,
      sql`group by 1 order by 4 desc, 2 desc`,
    ),
    centres(),
  ]);
  return {
    days,
    byDay: everyDay(from, days).map((day) => ({
      orders: 0,
      delivered: 0,
      gmv: 0,
      ...byDay.find((x) => x.day === day),
      day,
    })),
    byCategory,
    byPayment,
    places: places.map((p) => {
      const at = p.estate ? centre(p.estate) : null;
      return {
        ...p,
        minutes: p.minutes === null ? null : Math.round(p.minutes),
        at: at && { lng: at[0]!, lat: at[1]! },
      };
    }),
  };
}

/** Everything about one rider that someone on the phone to them needs. */
export async function riderNow(id: string): Promise<AdminRiderNow> {
  const rider = await Rider.findById(id);
  if (!rider) throw notFound('Rider not found.');
  const now = new Date();
  const [person, job, before, earnedToday, earnedWeek, deliveredToday] = await Promise.all([
    Account.findById(rider.accountId),
    activeJob(id),
    Job.findOne({
      riderId: id,
      status: { $in: ['completed', 'cancelled'] },
      finishedAt: { $exists: true },
    }).sort({
      finishedAt: -1,
    }),
    sumOf({ type: 'rider_earning', riderId: id, at: { $gte: dayStart(0, now) } }),
    sumOf({ type: 'rider_earning', riderId: id, at: { $gte: dayStart(6, now) } }),
    Order.count({ riderId: id, status: 'delivered', deliveredAt: { $gte: dayStart(0, now) } }),
  ]);
  const shops = await Business.find({
    id: { $in: [job, before].flatMap((j) => j?.businessId ?? []) },
  }).select('name');
  const shop = (of: string) => shops.find((b) => b.id === of)?.name ?? 'A business';
  const left = job?.drops.filter((d) => d.status === 'waiting') ?? [];
  const order = left[0] && (await Order.findById(left[0].orderId));
  let current: AdminRiderNow['current'] = null;
  if (job && order) {
    const track = await trackingOf(order);
    const at = track.rider && [track.rider.lng, track.rider.lat];
    const drop = [track.drop.lng, track.drop.lat];
    const pickup = [track.pickup.lng, track.pickup.lat];
    const km =
      at &&
      (job.status === 'picked_up' ? distanceKm(at, drop) : distanceKm(at, pickup) + distanceKm(pickup, drop));
    current = {
      orderId: order.id,
      order: order.number,
      stage: track.stage,
      pickup: shop(job.businessId),
      destination: left[0]!.estate,
      startedAt: job.acceptedAt?.toISOString() ?? null,
      etaMinutes: track.etaMinutes,
      kmLeft: km === null ? null : Math.round(km * DETOUR * 10) / 10,
      dueAt: dueAt(order).toISOString(),
      late: now > dueAt(order),
      more: left.length - 1,
    };
  }
  return {
    id: rider.id,
    name: person?.name || 'No name',
    phone: maskPhone(person?.phone),
    vehicle: rider.vehicle,
    plate: rider.plate ?? null,
    status: rider.status,
    suspended: rider.suspended,
    seenAt: rider.lastSeenAt?.toISOString() ?? null,
    current,
    previous: before
      ? {
          at: before.finishedAt!.toISOString(),
          from: shop(before.businessId),
          to: before.drops.map((d) => d.estate).join(', '),
          status: before.status,
          earnings: before.earnings,
        }
      : null,
    earnedToday,
    earnedWeek,
    deliveredToday,
  };
}
