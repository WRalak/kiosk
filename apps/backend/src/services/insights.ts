import { COUNTRIES, type CountryCode, type Subject } from '@kiosk/shared-types';
import { localTime, zoneOffset } from '@kiosk/utilities';
import type { AdminGrowth, PulseMetric } from '@kiosk/validation';
import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { inCountry } from '../country';
import { localDay, rows, type Filter, type Model } from '../database/model';
import * as t from '../models';
import { Case } from '../models/care';
import { Promotion } from '../models/commerce';
import { Job } from '../models/delivery';
import { CreditMove, LedgerEntry, Referral } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import { Application } from '../models/registration';
import { WAITING } from './registration-view';
import { Business, Order, Product } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { dayStart, REAL } from './finance';
import { TURNED_AWAY } from './orders';

const DAY = 86_400_000;
const o = t.orders;
/** Store reviewers' orders are never real business. */
const REAL_ORDER = { review: { $ne: true } };
const COUNTED = {
  ...REAL_ORDER,
  status: { $nin: ['cancelled', 'rejected'] as ('cancelled' | 'rejected')[] },
};

// ---- Today against other days ----

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
/** Where it usually is by now: two spreads either side of the middle of the last four weeks. */
export function usualFor(days: number[]): { from: number; to: number } | null {
  // Newest first. The days before the first order aren't days with nothing in them.
  const known = days.slice(0, days.findLastIndex((n) => n !== 0) + 1);
  if (known.length < 14) return null;
  const middle = mean(known);
  const spread = Math.sqrt(mean(known.map((n) => (n - middle) ** 2)));
  const wide = Math.max(2 * spread, Math.abs(middle) * 0.25, 2);
  return { from: Math.round(middle - wide), to: Math.round(middle + wide) };
}

/**
 * Up to this time of day, on each of the days it is compared with, so a morning is set against mornings. Also all of
 * yesterday, and this week so far against as much of the last one. One row can count towards several of these, and
 * people are counted once in each, so a week isn't its days added up.
 */
async function sameTime<T extends PgTable, R extends object>(
  model: Model<T>,
  at: AnyPgColumn,
  what: { [K in keyof R]: SQL },
  match: Filter<T>,
  now: Date,
) {
  const clock = localTime(now).toISOString().slice(11, 23);
  const monday = dayStart((localTime(now).getUTCDay() + 6) % 7, now);
  const found = await model.totals<R & { day: string }>(
    {
      day: sql`unnest(array[
        case when (${at} at time zone ${zoneOffset()}::interval)::time <= ${clock}::time then ${localDay(at)} end,
        case when ${at} >= ${dayStart(1, now)} and ${at} < ${dayStart(0, now)} then 'closed' end,
        case when ${at} >= ${monday} then 'week' when ${at} >= ${new Date(monday.getTime() - 7 * DAY)} and ${at} <= ${new Date(now.getTime() - 7 * DAY)} then 'before' end
      ])`,
      ...what,
    } as { [K in keyof (R & { day: string })]: SQL },
    { ...match, $sql: sql`${at} >= ${dayStart(28, now)} and ${at} <= ${now}` } as Filter<T>,
    sql`group by 1`,
  );
  const day = (ago: number) =>
    localTime(new Date(now.getTime() - ago * DAY))
      .toISOString()
      .slice(0, 10);
  return (key: keyof R) => {
    const called = (name: string) => Number(found.find((f) => f.day === name)?.[key] ?? 0);
    const of = (ago: number) => called(day(ago));
    const week = [1, 2, 3, 4, 5, 6, 7].map(of);
    return {
      now: of(0),
      yesterday: of(1),
      weekAverage: Math.round((week.reduce((a, b) => a + b, 0) / 7) * 10) / 10,
      lastWeek: of(7),
      lastMonth: of(28),
      closed: called('closed'),
      week: called('week'),
      weekBefore: called('before'),
      usual: usualFor(Array.from({ length: 28 }, (_, i) => of(i + 1))),
    };
  };
}
/** Something that is only known for this moment. */
const only = (now: number) => ({
  now,
  yesterday: null,
  weekAverage: null,
  lastWeek: null,
  lastMonth: null,
  closed: null,
  week: null,
  weekBefore: null,
  usual: null,
});

const l = t.ledgerEntries;
const net = (account: string) =>
  sql`coalesce(sum(case when ${l.credit} = ${account} then ${l.amount} when ${l.debit} = ${account} then -${l.amount} else 0 end), 0)`;
/** What KIOSK itself earned, from the ledger. */
export const REVENUE = sql`${net('commission_revenue')} + ${net('service_fee_revenue')} + ${net('ad_revenue')} + ${net('subscription_revenue')} + ${net('delivery_revenue')} + ${net('rider_cost')}`;

export async function pulseMetrics(now = new Date()): Promise<PulseMetric[]> {
  const n = sql`count(*)`;
  const waiting = (role: 'business' | 'rider') => Application.count({ ...WAITING, role });
  const [placed, delivered, trips, people, grants, payments, money, open, shops, riders, tickets] =
    await Promise.all([
      sameTime<
        typeof o,
        { n: number; gmv: number; buyers: number; shops: number; stopped: number; failed: number }
      >(
        Order,
        o.createdAt,
        {
          n,
          gmv: sql`coalesce(sum(${o.subtotal}) filter (where ${o.status} not in ('cancelled', 'rejected')), 0)`,
          buyers: sql`count(distinct ${o.customerId})`,
          shops: sql`count(distinct ${o.businessId})`,
          stopped: sql`count(*) filter (where ${o.status} in ('cancelled', 'rejected') and ${o.failReason} is null)`,
          failed: sql`count(*) filter (where ${o.failReason} is not null)`,
        },
        REAL_ORDER,
        now,
      ),
      sameTime<typeof o, { n: number }>(
        Order,
        o.deliveredAt,
        { n },
        { ...REAL_ORDER, status: 'delivered' },
        now,
      ),
      sameTime<typeof t.jobs, { riders: number }>(
        Job,
        t.jobs.acceptedAt,
        { riders: sql`count(distinct ${t.jobs.riderId})` },
        { review: false },
        now,
      ),
      sameTime<typeof t.accounts, { n: number }>(Account, t.accounts.createdAt, { n }, {}, now),
      sameTime<typeof t.roleGrants, { n: number }>(
        RoleGrant,
        t.roleGrants.createdAt,
        { n },
        { role: { $in: ['business', 'rider'] } },
        now,
      ),
      sameTime<typeof t.payments, { n: number }>(
        Payment,
        t.payments.createdAt,
        { n },
        { ...REAL, status: { $in: ['failed', 'expired'] } },
        now,
      ),
      sameTime<typeof l, { revenue: number; margin: number }>(
        LedgerEntry,
        l.at,
        {
          margin: sql`${net('delivery_revenue')} + ${net('rider_cost')} + ${net('delivery_subsidy_cost')}`,
          revenue: REVENUE,
        },
        REAL,
        now,
      ),
      Order.count({ ...REAL_ORDER, status: { $nin: ['delivered', 'cancelled', 'rejected'] } }),
      waiting('business'),
      waiting('rider'),
      Ticket.count({ status: 'open' }),
    ]);
  const m = (
    key: string,
    label: string,
    value: ReturnType<typeof only> | ReturnType<Awaited<ReturnType<typeof sameTime>>>,
    good: PulseMetric['good'],
    section: PulseMetric['section'],
    help: string,
    isMoney = false,
  ): PulseMetric => ({ key, label, ...value, good, section, help, money: isMoney });
  return [
    m('orders', 'Orders placed', placed('n'), 'up', 'orders', 'Every order, however it ended.'),
    m('completed', 'Delivered', delivered('n'), 'up', 'orders', 'By the time it was delivered.'),
    m(
      'open',
      'In progress',
      only(open),
      'neither',
      'orders',
      'Orders not yet delivered or cancelled, right now.',
    ),
    m(
      'cancelled',
      'Cancelled',
      placed('stopped'),
      'down',
      'orders',
      'Placed that day and since cancelled or rejected.',
    ),
    m(
      'failed',
      'Failed deliveries',
      placed('failed'),
      'down',
      'orders',
      'Placed that day, and the rider couldn’t hand it over.',
    ),
    m(
      'customers',
      'Customers ordering',
      placed('buyers'),
      'up',
      'customers',
      'Different people who placed an order.',
    ),
    m(
      'businesses',
      'Businesses with orders',
      placed('shops'),
      'up',
      'businesses',
      'Different shops that got an order.',
    ),
    m(
      'riders',
      'Riders delivering',
      trips('riders'),
      'up',
      'riders',
      'Different riders who accepted a trip.',
    ),
    m('joined', 'New accounts', people('n'), 'up', 'customers', 'Numbers that signed in for the first time.'),
    m('applied', 'New applications', grants('n'), 'up', 'approvals', 'Businesses, staff and riders added.'),
    m(
      'gmv',
      'GMV',
      placed('gmv'),
      'up',
      'overview',
      'Value of the goods in orders placed, not counting cancelled ones. It isn’t KIOSK’s money.',
      true,
    ),
    m(
      'revenue',
      'Platform revenue',
      money('revenue'),
      'up',
      'finance',
      'From the ledger: commission, service fees, adverts, plans and delivery fees, less rider pay.',
      true,
    ),
    m(
      'margin',
      'Delivery margin',
      money('margin'),
      'up',
      'finance',
      'From the ledger: delivery fees less everything riders are paid.',
      true,
    ),
    m(
      'unpaid',
      'Failed payments',
      payments('n'),
      'down',
      'transactions',
      'Payments started that day that failed or ran out, including ones the customer cancelled.',
    ),
    m('shops_waiting', 'Businesses to approve', only(shops), 'down', 'approvals', 'Waiting now.'),
    m('riders_waiting', 'Riders to approve', only(riders), 'down', 'approvals', 'Waiting now.'),
    m(
      'tickets',
      'Open tickets',
      only(tickets),
      'down',
      'support',
      'Support, disputes and calls for help, right now.',
    ),
  ];
}

export async function ordersByHour(now = new Date()) {
  const found = await Order.totals<{ day: string; hour: number; n: number }>(
    {
      day: localDay(o.createdAt),
      hour: sql`extract(hour from ${o.createdAt} at time zone ${zoneOffset()}::interval)::int`,
      n: sql`count(*)`,
    },
    {
      ...REAL_ORDER,
      $or: [
        { createdAt: { $gte: dayStart(0, now) } },
        { createdAt: { $gte: dayStart(7, now), $lt: dayStart(6, now) } },
      ],
    },
    sql`group by 1, 2`,
  );
  const today = localTime(now).toISOString().slice(0, 10);
  const of = (hour: number, isToday: boolean) =>
    found.find((f) => f.hour === hour && (f.day === today) === isToday)?.n ?? 0;
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    today: of(hour, true),
    lastWeek: of(hour, false),
  }));
}

type Linked = { kind: Subject; id: string; label: string };
/** The records behind an alert, while there are few enough to open one by one. */
export async function recordsBehind(key: string, now = new Date()): Promise<Linked[]> {
  const before = (minutes: number) => ({ $lt: new Date(now.getTime() - minutes * 60_000) });
  const orders = async (match: Filter<typeof o>): Promise<Linked[]> =>
    (
      await Order.find({ ...REAL_ORDER, ...match })
        .sort({ createdAt: 1 })
        .limit(5)
    ).map((x) => ({
      kind: 'order',
      id: x.id,
      label: x.number,
    }));
  const trips = async (match: Filter<typeof t.jobs>) => {
    const jobs = await Job.find({ review: false, ...match })
      .sort({ createdAt: 1 })
      .limit(5);
    return orders({ id: { $in: jobs.flatMap((j) => j.drops.map((d) => d.orderId)) } });
  };
  switch (key) {
    case 'payments-stuck': {
      const stuck = await Payment.find({ ...REAL, status: 'pending', createdAt: before(15) }).limit(5);
      return orders({ id: { $in: stuck.flatMap((p) => p.orderId ?? []) } });
    }
    case 'not-accepted':
      return orders({
        status: 'pending',
        updatedAt: before(15),
        scheduledFor: { $exists: false },
        $or: [{ paymentMethod: 'cash' }, { paymentStatus: 'paid' }],
      });
    case 'no-rider':
      return trips({ status: 'offered', createdAt: before(15) });
    case 'not-collected':
      return trips({ status: 'accepted', acceptedAt: before(45) });
    case 'slow':
      return orders({ status: 'on_the_way', updatedAt: before(180) });
    case 'sos':
      return (await Ticket.find({ kind: 'safety', status: 'open' }).sort({ createdAt: 1 }).limit(5)).map(
        (x) => ({
          kind: 'ticket',
          id: x.id,
          label: 'Open the request',
        }),
      );
    default:
      return [];
  }
}

// ---- Patterns that may deserve a case ----

export interface Signal {
  what: string;
  detail: string;
  kind: 'fraud' | 'misuse' | 'unsafe_product' | 'business_complaint' | 'incident' | 'suspicious_payment';
  subject: { kind: Subject; id: string };
  count: number;
}
/**
 * Counts that are unusual. Every one of them has innocent explanations, so nothing is ever done to anyone because
 * of one: a person looks, and decides.
 */
export async function signalsNow(now = new Date()): Promise<Signal[]> {
  const month = { $gte: new Date(now.getTime() - 30 * DAY) };
  const count = sql`count(*)`;
  type Row = { id: string; n: number };
  const [cash, refunds, held, products, shops, riders, payments, together, own, open] = await Promise.all([
    Order.totals<Row>(
      { id: sql`${o.customerId}`, n: count },
      {
        ...REAL_ORDER,
        createdAt: month,
        paymentMethod: 'cash',
        failReason: { $in: ['no_answer', 'refused', 'no_cash'] },
      },
      sql`group by 1 having count(*) >= 3 order by 2 desc limit 10`,
    ),
    rows<Row>(sql`select ${o.customerId} as id, count(*) as n from ${t.refunds} join ${o} on ${o.id} = ${t.refunds.orderId}
      where ${Refund.where({ kind: 'complaint', createdAt: month })} group by 1 having count(*) >= 3 order by 2 desc limit 10`),
    Referral.totals<Row>(
      { id: sql`${t.referrals.referrerId}`, n: count },
      { status: 'held' },
      sql`group by 1 order by 2 desc limit 10`,
    ),
    Product.find({ reports: { $gte: 3 }, blocked: false })
      .sort({ reports: -1 })
      .limit(10),
    Order.totals<Row & { of: number }>(
      {
        id: sql`${o.businessId}`,
        n: sql`count(*) filter (where ${TURNED_AWAY})`,
        of: count,
      },
      { ...REAL_ORDER, createdAt: month },
      sql`group by 1 having count(*) filter (where ${TURNED_AWAY}) >= greatest(5, count(*) * 0.3) order by 2 desc limit 10`,
    ),
    Order.totals<Row>(
      { id: sql`${o.riderId}`, n: count },
      { ...REAL_ORDER, createdAt: month, failReason: { $exists: true }, riderId: { $exists: true } },
      sql`group by 1 having count(*) >= 4 order by 2 desc limit 10`,
    ),
    rows<Row>(sql`select ${o.customerId} as id, count(*) as n from ${t.payments} join ${o} on ${o.id} = ${t.payments.orderId}
      where ${Payment.where({ simulated: false, status: { $in: ['failed', 'expired'] }, createdAt: { $gte: new Date(now.getTime() - DAY) } })}
      group by 1 having count(*) >= 6 order by 2 desc limit 10`),
    // One rider carrying nearly everything between one shop and one customer.
    rows<Row>(sql`select rider as id, max(n) as n from (
        select ${o.riderId} as rider, count(*) as n, sum(count(*)) over (partition by ${o.businessId}, ${o.customerId}) as of
        from ${o} where ${Order.where({ ...REAL_ORDER, createdAt: month, status: 'delivered' })} and ${o.riderId} is not null
        group by ${o.businessId}, ${o.customerId}, ${o.riderId}) pairs
      where n >= 8 and n >= of * 0.8 group by 1 order by 2 desc limit 10`),
    // People ordering from a shop they work in, or carrying what they ordered themselves.
    rows<Row>(sql`select ${o.customerId} as id, count(*) as n from ${o}
      where ${Order.where({ ...REAL_ORDER, createdAt: month, status: 'delivered' })}
        and exists (select 1 from ${t.roleGrants} where ${t.roleGrants.accountId} = ${o.customerId}
          and (${t.roleGrants.businessId} = ${o.businessId} or ${t.roleGrants.riderId} = ${o.riderId}))
      group by 1 having count(*) >= 5 order by 2 desc limit 10`),
    Case.find({ status: { $ne: 'closed' } }),
  ]);
  const found: Signal[] = [
    ...cash.map((r) => ({
      what: 'Cash deliveries that failed',
      detail: 'Didn’t answer, refused or had no cash, in 30 days',
      kind: 'misuse' as const,
      subject: { kind: 'customer' as const, id: r.id },
      count: r.n,
    })),
    ...refunds.map((r) => ({
      what: 'Refund requests',
      detail: 'Complaints about delivered orders, in 30 days',
      kind: 'fraud' as const,
      subject: { kind: 'customer' as const, id: r.id },
      count: r.n,
    })),
    ...payments.map((r) => ({
      what: 'Failed payments',
      detail: 'Within a day',
      kind: 'suspicious_payment' as const,
      subject: { kind: 'customer' as const, id: r.id },
      count: r.n,
    })),
    ...held.map((r) => ({
      what: 'Invitations held back',
      detail: 'They look like the same person more than once',
      kind: 'misuse' as const,
      subject: { kind: 'customer' as const, id: r.id },
      count: r.n,
    })),
    ...products.map((p) => ({
      what: 'Product reports',
      detail: 'From different customers since staff last looked',
      kind: 'unsafe_product' as const,
      subject: { kind: 'product' as const, id: p.id },
      count: p.reports,
    })),
    ...shops.map((r) => ({
      what: 'Orders turned away',
      detail: `Out of ${r.of} in 30 days`,
      kind: 'business_complaint' as const,
      subject: { kind: 'business' as const, id: r.id },
      count: r.n,
    })),
    ...riders.map((r) => ({
      what: 'Deliveries that failed',
      detail: 'In 30 days',
      kind: 'incident' as const,
      subject: { kind: 'rider' as const, id: r.id },
      count: r.n,
    })),
    ...together.map((r) => ({
      what: 'Same shop, same customer, same rider',
      detail: 'Deliveries in 30 days. It can be a regular customer near a rider who waits by the shop',
      kind: 'fraud' as const,
      subject: { kind: 'rider' as const, id: r.id },
      count: r.n,
    })),
    ...own.map((r) => ({
      what: 'Orders from their own shop, or carried by themselves',
      detail: 'Delivered in 30 days. Staff may buy where they work',
      kind: 'fraud' as const,
      subject: { kind: 'customer' as const, id: r.id },
      count: r.n,
    })),
  ];
  return found.filter(
    (s) => !open.some((c) => c.subjectKind === s.subject.kind && c.subjectId === s.subject.id),
  );
}

// ---- Growth ----

/** The day a meaning last changed. Change it with the words, so nobody compares two different things. */
const WRITTEN = '2026-12-24';
const DEFINITIONS = [
  { name: 'Week', meaning: 'Monday to Sunday on this country’s clock. The current week isn’t over yet.' },
  {
    name: 'Order',
    meaning: 'An order that wasn’t cancelled or rejected. Orders by app-store reviewers are never counted.',
  },
  {
    name: 'GMV',
    meaning: 'What the goods in those orders cost, before fees and discounts. It isn’t KIOSK’s money.',
  },
  { name: 'Average order', meaning: 'GMV divided by orders.' },
  {
    name: 'Activated customer',
    meaning: 'Joined in the period shown and has had at least one order delivered since.',
  },
  {
    name: 'Repeat rate',
    meaning: 'Of customers with a delivered order in the period, how many had two or more.',
  },
  {
    name: 'Order frequency',
    meaning: 'Orders in the last 28 days divided by the customers who placed them.',
  },
  {
    name: 'Cohort',
    meaning:
      'Everyone who joined in one week. Each column is how many of them ordered that many weeks later.',
  },
  {
    name: 'Activated business',
    meaning: 'Joined in the period, is approved, and has delivered at least one order.',
  },
  {
    name: 'Kept business',
    meaning: 'Delivered an order in the 28 days before last, and again in the last 28 days.',
  },
  { name: 'Active rider', meaning: 'An approved rider who finished a trip in the last 28 days.' },
  {
    name: 'Steps to a second order',
    meaning:
      'Everyone who joined in the period, however long ago. People who joined this week have had less time, so the last steps are always a little low.',
  },
  {
    name: 'Source',
    meaning:
      'Invited means they signed up with a friend’s code. Nothing else about where they came from is known.',
  },
].map((d) => ({ ...d, since: WRITTEN }));

const pct = (part: number, of: number) => (of ? Math.round((part / of) * 1000) / 10 : null);
const DELIVERED = { ...REAL_ORDER, status: 'delivered' as const };
interface Steps {
  /** Null on the row about everybody. */
  invited: boolean | null;
  n: number;
  first: number;
  delivered: number;
  second: number;
  firstDays: number | null;
  deliveredDays: number | null;
  secondDays: number | null;
}
const daysTo = (step: 'first' | 'delivered' | 'second') =>
  sql`round((percentile_cont(0.5) within group (order by extract(epoch from ${sql.identifier(step)} - joined) / 86400) filter (where ${sql.identifier(step)} is not null))::numeric, 1)::float8`;
const weekOf = (at: AnyPgColumn) =>
  sql`to_char(date_trunc('week', ${at} at time zone ${zoneOffset()}::interval), 'YYYY-MM-DD')`;

export async function growthOf(
  weeks: number,
  countries: readonly CountryCode[],
  now = new Date(),
): Promise<AdminGrowth> {
  const monday = localTime(now);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) - (weeks - 1) * 7);
  const first = monday.toISOString().slice(0, 10);
  // Midnight there, on the first Monday.
  const start = dayStart(
    Math.round((Date.parse(localTime(now).toISOString().slice(0, 10)) - Date.parse(first)) / DAY),
    now,
  );
  const labels = Array.from({ length: weeks }, (_, i) =>
    new Date(Date.parse(first) + i * 7 * DAY).toISOString().slice(0, 10),
  );
  const recent = new Date(now.getTime() - 28 * DAY);
  const earlier = new Date(now.getTime() - 56 * DAY);
  const since = { createdAt: { $gte: start } };
  const count = sql`count(*)`;
  type Weekly = { week: string; n: number };
  const joined = (role: 'business' | 'rider') =>
    RoleGrant.totals<Weekly>(
      { week: weekOf(t.roleGrants.createdAt), n: count },
      { ...since, role, ...(role === 'business' && { staffRole: 'owner' as const }) },
      sql`group by 1`,
    );
  const g = t.roleGrants;
  const [
    orders,
    customers,
    firsts,
    shopsNew,
    ridersNew,
    working,
    cohortRows,
    activated,
    [repeat],
    [frequency],
    [shops],
    [kept],
    [riders],
    referrals,
    [spent],
    promotions,
    categories,
    places,
    names,
    steps,
  ] = await Promise.all([
    Order.totals<{ week: string; n: number; buyers: number; gmv: number; shops: number }>(
      {
        week: weekOf(o.createdAt),
        n: count,
        buyers: sql`count(distinct ${o.customerId})`,
        gmv: sql`coalesce(sum(${o.subtotal}), 0)`,
        shops: sql`count(distinct ${o.businessId})`,
      },
      { ...COUNTED, ...since },
      sql`group by 1`,
    ),
    Account.totals<Weekly>({ week: weekOf(t.accounts.createdAt), n: count }, since, sql`group by 1`),
    rows<Weekly>(sql`select to_char(date_trunc('week', first at time zone ${zoneOffset()}::interval), 'YYYY-MM-DD') as week, count(*) as n
      from (select min(${o.createdAt}) as first from ${o} where ${Order.where(COUNTED)} group by ${o.customerId}) firsts
      where first >= ${start} group by 1`),
    joined('business'),
    joined('rider'),
    Job.totals<Weekly>(
      { week: weekOf(t.jobs.finishedAt), n: sql`count(distinct ${t.jobs.riderId})` },
      { status: 'completed', review: false, finishedAt: { $gte: start } },
      sql`group by 1`,
    ),
    rows<{ week: string; later: number; n: number }>(sql`
      with people as (select ${t.accounts.id} as id, ${weekOf(t.accounts.createdAt)} as week from ${t.accounts} where ${Account.where(since)}),
        active as (select distinct ${o.customerId} as id, ${weekOf(o.createdAt)} as week from ${o} where ${Order.where({ ...COUNTED, ...since })})
      select people.week as week, (active.week::date - people.week::date) / 7 as later, count(*) as n
      from people join active on active.id = people.id where active.week >= people.week group by 1, 2`),
    rows<Weekly>(sql`select ${weekOf(t.accounts.createdAt)} as week, count(*) as n from ${t.accounts}
      where ${Account.where(since)} and exists (select 1 from ${o} where ${o.customerId} = ${t.accounts.id} and ${Order.where({ ...REAL_ORDER, status: 'delivered' })})
      group by 1`),
    rows<{
      buyers: number;
      again: number;
    }>(sql`select count(*) as buyers, count(*) filter (where n > 1) as again
      from (select count(*) as n from ${o} where ${Order.where({ ...REAL_ORDER, status: 'delivered', deliveredAt: { $gte: start } })} group by ${o.customerId}) each`),
    Order.totals<{ n: number; buyers: number }>(
      { n: count, buyers: sql`count(distinct ${o.customerId})` },
      { ...COUNTED, createdAt: { $gte: recent } },
    ),
    rows<{ n: number; selling: number }>(sql`select count(*) as n,
        count(*) filter (where exists (select 1 from ${o} where ${o.businessId} = ${t.businesses.id} and ${Order.where({ ...REAL_ORDER, status: 'delivered' })})) as selling
      from ${t.businesses} where ${Business.where({ ...since, status: 'active', review: false })}`),
    rows<{
      before: number;
      still: number;
    }>(sql`select count(*) as before, count(*) filter (where still) as still from (
        select bool_or(${o.deliveredAt} >= ${recent}) as still, bool_or(${o.deliveredAt} < ${recent}) as was
        from ${o} where ${Order.where({ ...REAL_ORDER, status: 'delivered', deliveredAt: { $gte: earlier } })} group by ${o.businessId}) shops where was`),
    rows<{ n: number; active: number }>(sql`select count(*) as n,
        count(*) filter (where exists (select 1 from ${t.jobs} where ${t.jobs.riderId} = ${g.riderId} and ${Job.where({ status: 'completed', review: false, finishedAt: { $gte: recent } })})) as active
      from ${g} where ${RoleGrant.where({ role: 'rider', status: 'approved' })}`),
    Referral.totals<{ status: string; n: number }>(
      { status: sql`${t.referrals.status}`, n: count },
      since,
      sql`group by 1`,
    ),
    CreditMove.totals<{ amount: number }>(
      { amount: sql`coalesce(sum(${t.creditMoves.change}), 0)` },
      { ...since, kind: 'referral' },
    ),
    rows<{ id: string; uses: number; cost: number; sales: number; fresh: number }>(sql`
      select used ->> 'promotionId' as id, count(*) as uses,
        coalesce(sum((used ->> 'amount')::bigint) filter (where used ->> 'funder' = 'kiosk'), 0) as cost,
        sum(${o.subtotal}) as sales,
        count(*) filter (where not exists (select 1 from ${o} earlier where earlier.customer_id = ${o.customerId} and earlier.created_at < ${o.createdAt})) as fresh
      from ${o}, jsonb_array_elements(${o.promotions}) used where ${Order.where({ ...COUNTED, ...since })}
      group by 1 order by 2 desc limit 20`),
    rows<{
      category: AdminGrowth['categories'][number]['category'];
      n: number;
      gmv: number;
      revenue: number;
    }>(sql`
      select ${t.businesses.category} as category, count(*) as n, sum(${o.subtotal}) as gmv, sum(${o.commission}) as revenue
      from ${o} join ${t.businesses} on ${t.businesses.id} = ${o.businessId} where ${Order.where({ ...COUNTED, ...since })}
      group by 1 order by 3 desc`),
    Order.totals<{ estate: string; n: number; buyers: number; gmv: number }>(
      {
        estate: sql`coalesce(${o['address.estate']}, 'Pickup')`,
        n: count,
        buyers: sql`count(distinct ${o.customerId})`,
        gmv: sql`sum(${o.subtotal})`,
      },
      { ...COUNTED, ...since },
      sql`group by 1 order by 4 desc limit 30`,
    ),
    Promotion.find({}),
    rows<Steps>(sql`with people as (
        select ${t.accounts.createdAt} as joined,
          exists (select 1 from ${t.referrals} where ${t.referrals.friendId} = ${t.accounts.id}) as invited,
          (select min(${o.createdAt}) from ${o} where ${o.customerId} = ${t.accounts.id} and ${Order.where(COUNTED)}) as first,
          (select min(${o.deliveredAt}) from ${o} where ${o.customerId} = ${t.accounts.id} and ${Order.where(DELIVERED)}) as delivered,
          (select ${o.createdAt} from ${o} where ${o.customerId} = ${t.accounts.id} and ${Order.where(COUNTED)} order by ${o.createdAt} offset 1 limit 1) as second
        from ${t.accounts} where ${Account.where(since)})
      select invited, count(*) as n, count(first) as first, count(delivered) as delivered, count(second) as second,
        ${daysTo('first')} as "firstDays", ${daysTo('delivered')} as "deliveredDays", ${daysTo('second')} as "secondDays"
      from people group by grouping sets ((), (invited))`),
  ]);
  const at = <R extends { week: string }>(list: R[], week: string) => list.find((r) => r.week === week);
  const byWeek = labels.map((week) => {
    const w = at(orders, week);
    return {
      week,
      newCustomers: at(customers, week)?.n ?? 0,
      orders: w?.n ?? 0,
      buyers: w?.buyers ?? 0,
      firstOrders: at(firsts, week)?.n ?? 0,
      gmv: w?.gmv ?? 0,
      averageOrder: w?.n ? Math.round(w.gmv / w.n) : 0,
      newBusinesses: at(shopsNew, week)?.n ?? 0,
      sellingBusinesses: w?.shops ?? 0,
      newRiders: at(ridersNew, week)?.n ?? 0,
      workingRiders: at(working, week)?.n ?? 0,
    };
  });
  const cohorts = labels.map((week, i) => ({
    week,
    size: at(customers, week)?.n ?? 0,
    activated: at(activated, week)?.n ?? 0,
    // Weeks that haven't happened yet are left out, not shown as nought.
    kept: Array.from(
      { length: weeks - i },
      (_, later) => cohortRows.find((c) => c.week === week && c.later === later)?.n ?? 0,
    ),
  }));
  const size = cohorts.reduce((sum, c) => sum + c.size, 0);
  const everyone = steps.find((s) => s.invited === null);
  const invited = (status: string) => referrals.find((r) => r.status === status)?.n ?? 0;
  return {
    weeks,
    definitions: DEFINITIONS,
    funnel: [
      { step: 'Joined', people: everyone?.n ?? 0, days: null },
      { step: 'Placed a first order', people: everyone?.first ?? 0, days: everyone?.firstDays ?? null },
      { step: 'Got it', people: everyone?.delivered ?? 0, days: everyone?.deliveredDays ?? null },
      { step: 'Placed a second order', people: everyone?.second ?? 0, days: everyone?.secondDays ?? null },
    ],
    sources: [true, false].map((invited) => {
      const from = steps.find((s) => s.invited === invited);
      return {
        source: invited ? 'Invited by a friend' : 'Not known',
        joined: from?.n ?? 0,
        ordered: from?.first ?? 0,
        again: from?.second ?? 0,
      };
    }),
    byWeek,
    cohorts,
    totals: {
      activated: pct(
        cohorts.reduce((sum, c) => sum + c.activated, 0),
        size,
      ),
      activatedOf: size,
      repeat: pct(repeat!.again, repeat!.buyers),
      repeatOf: repeat!.buyers,
      ordersEach: frequency!.buyers ? Math.round((frequency!.n / frequency!.buyers) * 10) / 10 : null,
      businessActivated: pct(shops!.selling, shops!.n),
      businessActivatedOf: shops!.n,
      businessKept: pct(kept!.still, kept!.before),
      businessKeptOf: kept!.before,
      riderActive: pct(riders!.active, riders!.n),
      riderActiveOf: riders!.n,
    },
    referrals: {
      invited: referrals.reduce((sum, r) => sum + r.n, 0),
      rewarded: invited('rewarded'),
      held: invited('held'),
      spent: Math.max(0, spent!.amount),
    },
    promotions: promotions.map((p) => {
      const known = names.find((x) => x.id === p.id);
      return {
        name: known ? [known.name, known.code].filter(Boolean).join(' · ') : 'A removed offer',
        uses: p.uses,
        cost: p.cost,
        sales: p.sales,
        newCustomers: p.fresh,
      };
    }),
    categories: categories.map((c) => ({
      category: c.category,
      orders: c.n,
      gmv: c.gmv,
      revenue: c.revenue,
    })),
    places: places.map((p) => ({ estate: p.estate, orders: p.n, buyers: p.buyers, gmv: p.gmv })),
    countries: await Promise.all(
      countries.map((code) =>
        inCountry(code, async () => {
          const [[w], metrics] = await Promise.all([
            Order.totals<{ n: number; gmv: number }>(
              { n: count, gmv: sql`coalesce(sum(${o.subtotal}), 0)` },
              { ...COUNTED, ...since },
            ),
            LedgerEntry.totals<{ revenue: number }>(
              {
                revenue: sql`coalesce(sum(case
                  when ${t.ledgerEntries.credit} in ('commission_revenue', 'service_fee_revenue', 'delivery_revenue', 'ad_revenue', 'subscription_revenue', 'rider_cost') then ${t.ledgerEntries.amount} else 0 end
                  - case when ${t.ledgerEntries.debit} in ('commission_revenue', 'service_fee_revenue', 'delivery_revenue', 'ad_revenue', 'subscription_revenue', 'rider_cost') then ${t.ledgerEntries.amount} else 0 end), 0)`,
              },
              { ...REAL, at: { $gte: start } },
            ),
          ]);
          return {
            country: COUNTRIES[code].name,
            currency: COUNTRIES[code].currency.code,
            orders: w!.n,
            gmv: w!.gmv,
            revenue: metrics[0]!.revenue,
          };
        }),
      ),
    ),
  };
}
