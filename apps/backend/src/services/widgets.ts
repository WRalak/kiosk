import { NO_ANSWER } from './orders';
import {
  BLOCKS,
  DASHBOARD,
  DASHBOARD_CHARTS,
  maySeeWidget,
  WIDGETS,
  type Dashboard,
  type DashboardChart,
  type WidgetKey,
} from '@kiosk/shared-types';
import { localTime } from '@kiosk/utilities';
import type { AdminDashboard } from '@kiosk/validation';
import { sql, type SQL } from 'drizzle-orm';
import type { Deps } from '../app';
import { addUp, localDay, rows } from '../database/model';
import * as t from '../models';
import { Counter, Promotion } from '../models/commerce';
import { Job } from '../models/delivery';
import { Campaign, LedgerEntry, Payout, Referral } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import { Application } from '../models/registration';
import { WAITING } from './registration-view';
import { Business, Order, Rider } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { customerBoard, salesBoard } from './boards';
import { dayStart, REAL } from './finance';
import { healthBoard } from './health-board';
import { LATE_AFTER } from './jobs';
import { balance } from './ledger';
import { appWeek } from './monitor';
import { activeCustomer, OPEN, openShops, VIEWS } from './now';
import { UNMATCHED } from './payouts';
import type { Access } from './permissions';
import { profitabilityOf } from './reports';

const DAY = 86_400_000;
const REAL_ORDER = { review: { $ne: true } };
const n = sql`count(*)`;
const o = t.orders;

/** A business with something nobody has settled: its own ticket, a dispute about its order, or a case. */
export const HAS_ISSUE = sql`(
  exists (select 1 from ${t.tickets} join ${o} on ${o.id} = ${t.tickets.orderId}
    where ${o.businessId} = ${t.businesses.id} and ${t.tickets.kind} = 'dispute' and ${t.tickets.status} = 'open')
  or exists (select 1 from ${t.tickets} join ${t.staff} on ${t.staff.accountId} = ${t.tickets.accountId}
    where ${t.staff.businessId} = ${t.businesses.id} and ${t.tickets.role} = 'business' and ${t.tickets.status} = 'open')
  or exists (select 1 from ${t.cases} where ${t.cases.subjectKind} = 'business'
    and ${t.cases.subjectId} = ${t.businesses.id} and ${t.cases.status} <> 'closed'))`;
/** Orders of the last day that nobody at the shop answered: closed for it, or still waiting after a quarter of an hour. */
export const unanswered = (now = new Date()): SQL => sql`(select count(*)::int from ${o}
  where ${o.businessId} = ${t.businesses.id} and not ${o.review} and ${o.createdAt} >= ${new Date(now.getTime() - 86_400_000)}
    and (${o.closeReason} = ${NO_ANSWER} or (${o.status} = 'pending' and ${o.scheduledFor} is null
      and (${o.paymentMethod} = 'cash' or ${o.paymentStatus} = 'paid')
      and ${o.createdAt} < ${new Date(now.getTime() - 15 * 60_000)})))`;
/** Closed or paused by hand for longer than this many days, and not by KIOSK. */
export const longPaused = (days: number, now = new Date()): SQL => sql`(${t.businesses.status} = 'active'
  and (not ${t.businesses.open} or ${t.businesses['pause.until']} > ${now})
  and coalesce(${t.businesses['pause.since']}, ${t.businesses.updatedAt}) < ${new Date(now.getTime() - days * 86_400_000)})`;
export const SOLD_LATELY = (now = new Date()): SQL =>
  sql`exists (select 1 from ${o} where ${o.businessId} = ${t.businesses.id} and not ${o.review}
    and ${o.status} not in ('cancelled', 'rejected') and ${o.createdAt} >= ${dayStart(29, now)})`;

interface Asked {
  deps: Deps;
  now: Date;
  days: number;
  /** The tickets this role works with. */
  tickets: object;
}
const share = (part: number, of: number) => (of ? Math.round((part / of) * 1000) / 10 : null);
/** Percent against the period before, or null when there was nothing then to compare with. */
const against = (now: number, before: number) =>
  before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null;

/** One way to count each figure. Those that need the same totals share one question to the database. */
function counters({ deps, now, days, tickets }: Asked) {
  const from = dayStart(days - 1, now);
  const before = new Date(from.getTime() - days * DAY);
  const since = { $gte: from };
  const till = new Date(now.getTime() + 1);
  const kept = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    if (!kept.has(key)) kept.set(key, work());
    return kept.get(key) as Promise<T>;
  };
  const books = () => once('books', () => profitabilityOf({}, { from, to: till }));
  const booksBefore = () => once('booksBefore', () => profitabilityOf({}, { from: before, to: from }));
  const board = () => once('customers', () => customerBoard(days));
  const sales = () => once('sales', () => salesBoard(days));
  const ended = () =>
    once('ended', async () => {
      const [row] = await Order.totals<{
        placed: number;
        delivered: number;
        failed: number;
        stopped: number;
        trips: number;
        late: number;
        offers: number;
        codes: number;
      }>(
        {
          placed: n,
          stopped: sql`count(*) filter (where ${o.status} in ('cancelled', 'rejected'))`,
          delivered: sql`count(*) filter (where ${o.status} = 'delivered' and ${o['address.estate']} is not null)`,
          failed: sql`count(${o.failReason})`,
          trips: sql`count(*) filter (where ${o.status} = 'delivered' and ${o.riderId} is not null)`,
          late: sql`count(*) filter (where ${o.status} = 'delivered' and ${o.riderId} is not null
            and ${o.deliveredAt} > coalesce(${o.scheduledFor}, ${o.createdAt}) + ${`${LATE_AFTER / 1000} seconds`}::interval)`,
          offers: sql`count(*) filter (where jsonb_array_length(${o.promotions}) > 0)`,
          codes: sql`count(${o.code})`,
        },
        { ...REAL_ORDER, createdAt: since },
      );
      return row!;
    });
  const sent = (who: 'businessId' | 'riderId') => async () => {
    const [row] = await LedgerEntry.totals<{ amount: number }>(
      { amount: addUp(t.ledgerEntries.amount) },
      { ...REAL, type: 'payout', debit: 'payouts_in_transit', [who]: { $exists: true }, at: since },
    );
    return Number(row!.amount);
  };
  const waiting = { status: 'waiting' as const };
  const open = { ...tickets, status: 'open' as const };
  const support = { kind: { $in: ['support' as const, 'safety' as const] } };
  const running = { active: true, startsAt: { $lte: now }, endsAt: { $gt: now } };
  const real = { review: false };

  const how: Record<WidgetKey, () => PromiseLike<number | string | null>> = {
    orders_all: () => Order.count(REAL_ORDER),
    orders_today: () => Order.count(VIEWS.today()),
    orders_active: () => Order.count({ ...REAL_ORDER, status: { $in: OPEN } }),
    orders_pending: () => Order.count(VIEWS.pending()),
    orders_preparing: () => Order.count(VIEWS.kitchen()),
    orders_awaiting_rider: async () => {
      const [row] = await Job.totals<{ n: number }>(
        { n: sql`coalesce(sum(jsonb_array_length(${t.jobs.drops})), 0)::int` },
        { status: 'offered', review: false },
      );
      return row!.n;
    },
    orders_unassigned: () => Order.count(VIEWS.unassigned()),
    deliveries_active: () => Job.count({ review: false, status: { $in: ['accepted', 'picked_up'] } }),
    deliveries_late: () => Order.count(VIEWS.late(now)),
    deliveries_failed: () => Order.count({ ...REAL_ORDER, failReason: { $exists: true }, updatedAt: since }),
    orders_completed: () => Order.count({ ...REAL_ORDER, status: 'delivered', deliveredAt: since }),
    completion_rate: async () => {
      const x = await ended();
      return share(x.delivered, x.delivered + x.failed);
    },
    cancellation_rate: async () => {
      const x = await ended();
      return share(x.stopped, x.placed);
    },
    riders_active: () => Rider.count({ suspended: false, status: { $ne: 'offline' } }),
    riders_available: () => Rider.count({ suspended: false, status: 'online' }),
    riders_delivering: () => Rider.count({ suspended: false, status: 'on_delivery' }),
    riders_waiting: () => Application.count({ ...WAITING, role: 'rider' }),
    riders_documents: () =>
      Rider.count({
        $sql: sql`exists (select 1 from jsonb_array_elements(${t.riders.documents}) as d
          where (d ->> 'expiresAt')::timestamptz < ${new Date(now.getTime() + 30 * DAY).toISOString()}::timestamptz)`,
      }),
    riders_cash: async () => {
      const [row] = await Rider.totals<{ n: number }>({ n: addUp(t.riders.cashInHand) }, {});
      return Number(row!.n);
    },
    riders_suspended: () => Rider.count({ suspended: true }),
    riders_on_time: async () => {
      const x = await ended();
      return share(x.trips - x.late, x.trips);
    },
    businesses_all: () => Business.count(real),
    businesses_waiting: () => Application.count({ ...WAITING, role: 'business' }),
    businesses_approved: () => Business.count({ ...real, status: 'active' }),
    businesses_rejected: () => Application.count({ role: 'business', status: 'rejected' }),
    businesses_suspended: () => Business.count({ ...real, status: 'suspended' }),
    businesses_active: () => Business.count({ ...real, status: 'active', $sql: SOLD_LATELY(now) }),
    businesses_online: async () => (await openShops(now)).length,
    businesses_ordering: async () => {
      const [row] = await Order.totals<{ n: number }>(
        { n: sql`count(distinct ${o.businessId})` },
        { ...REAL_ORDER, createdAt: since },
      );
      return row!.n;
    },
    businesses_new: () => Business.count({ ...real, createdAt: since }),
    businesses_issues: () => Business.count({ ...real, $sql: HAS_ISSUE }),
    customers_all: () => Account.count({ deletion: { $exists: false } }),
    customers_online: () => Account.count(activeCustomer(now)),
    customers_new: async () => (await board()).joined,
    customers_ordering: async () => (await board()).ordering,
    customers_repeat: async () => (await board()).repeat,
    customers_kept: async () => {
      const x = await board();
      return share(x.kept, x.before);
    },
    gmv: async () => (await books()).gmv,
    collections: async () => {
      const [row] = await LedgerEntry.totals<{ amount: number }>(
        { amount: addUp(t.ledgerEntries.amount) },
        { ...REAL, type: 'customer_payment', at: since },
      );
      return Number(row!.amount);
    },
    revenue: async () => (await books()).netRevenue,
    commissions: async () => (await books()).commission,
    delivery_fees: async () => (await books()).deliveryFees,
    service_fees: async () => (await books()).serviceFees,
    rider_pay: async () => (await books()).riderPayments,
    settled: sent('businessId'),
    riders_paid: sent('riderId'),
    refunded: async () => (await books()).refunds,
    merchant_balances: () => balance('business_payable', REAL),
    rider_liabilities: () => balance('rider_payable', REAL),
    settlements_pending: () => Payout.count({ ...waiting, payeeType: 'business' }),
    payouts_pending: () => Payout.count({ ...waiting, payeeType: 'rider' }),
    refunds_waiting: () => Refund.count({ status: 'requested' }),
    payments_failed: () =>
      Payment.count({ ...REAL, status: { $in: ['failed', 'expired'] }, createdAt: since }),
    payments_unreconciled: async () => {
      const [lost, silent] = await Promise.all([
        Payment.count(UNMATCHED),
        // The provider normally answers within two minutes.
        Payment.count({ ...REAL, status: 'pending', createdAt: { $lt: new Date(now.getTime() - 120_000) } }),
      ]);
      return lost + silent;
    },
    tickets_open: () => Ticket.count({ ...open, ...support }),
    tickets_unassigned: () => Ticket.count({ ...open, ...support, ownerId: { $exists: false } }),
    tickets_urgent: () => Ticket.count({ ...open, ...support, priority: { $in: ['urgent', 'high'] } }),
    tickets_unanswered: () => Ticket.count({ ...open, ...support, firstReplyAt: { $exists: false } }),
    tickets_resolved: () =>
      Ticket.count({ ...tickets, ...support, status: 'resolved', updatedAt: { $gte: dayStart(0, now) } }),
    tickets_minutes: async () => {
      const x = t.tickets;
      const [row] = await Ticket.totals<{ m: number | null }>(
        { m: sql`(avg(extract(epoch from ${x.resolvedAt} - ${x.createdAt})) / 60)::float8` },
        { ...tickets, ...support, status: 'resolved', resolvedAt: since },
      );
      return row!.m === null ? null : Math.round(row!.m);
    },
    disputes_open: () => Ticket.count({ ...open, kind: 'dispute' }),
    promo_orders: async () => (await ended()).offers,
    promo_running: async () => {
      const [offers, adverts] = await Promise.all([
        Promotion.count({ ...running, businessId: { $exists: false } }),
        Campaign.count({ status: 'approved', startsAt: { $lte: now }, endsAt: { $gt: now } }),
      ]);
      return offers + adverts;
    },
    promo_ending: () =>
      Promotion.count({
        ...running,
        businessId: { $exists: false },
        endsAt: { $gt: now, $lt: new Date(now.getTime() + 7 * DAY) },
      }),
    coupon_uses: async () => (await ended()).codes,
    referrals_paid: () => Referral.count({ status: 'rewarded', rewardedAt: since }),
    promo_spend: async () => {
      const x = await books();
      return x.promotions + x.referrals + x.loyalty;
    },
    orders_growth: async () => {
      const [[was], x] = await Promise.all([
        Order.totals<{ n: number }>({ n }, { ...REAL_ORDER, createdAt: { $gte: before, $lt: from } }),
        ended(),
      ]);
      return against(x.placed, was!.n);
    },
    gmv_growth: async () => against((await books()).gmv, (await booksBefore()).gmv),
    revenue_growth: async () => against((await books()).netRevenue, (await booksBefore()).netRevenue),
    businesses_growth: async () => {
      const [all, fresh] = await Promise.all([
        Business.count({ ...real, status: 'active' }),
        Business.count({ ...real, status: 'active', createdAt: since }),
      ]);
      return against(all, all - fresh);
    },
    place_top: async () => (await sales()).places.find((p) => p.estate && p.gmv > 0)?.estate ?? null,
    category_top: async () => (await sales()).byCategory.find((c) => c.gmv > 0)?.category ?? null,
    health_bad: async () => {
      const beats = await Counter.find({ id: /^beat:/ });
      const parts = await healthBoard(deps, { beats, apps: await appWeek(now) });
      return parts.filter((p) => p.state === 'down' || p.state === 'warning').length;
    },
  };
  return { how, from };
}

/** Every day of the period, so a day without anything is a zero and not a gap. */
const everyDay = (from: Date, days: number) =>
  Array.from({ length: days }, (_, i) =>
    localTime(new Date(from.getTime() + i * DAY + DAY / 2))
      .toISOString()
      .slice(0, 10),
  );

/** Charts always cover a week or more: one day is a single point. */
async function chart(key: DashboardChart, days: number, tickets: object, now: Date) {
  const from = dayStart(days - 1, now);
  const at = (column: Parameters<typeof localDay>[0], table: SQL, pick: SQL, where: SQL) =>
    rows<{ day: string; n: number }>(
      sql`select ${localDay(column)} as day, (${pick})::float8 as n from ${table} where ${column} >= ${from} and ${where} group by 1`,
    );
  const two = async (a: Promise<{ day: string; n: number }[]>, b?: Promise<{ day: string; n: number }[]>) => {
    const [first, second] = await Promise.all([a, b]);
    return everyDay(from, days).map((day) => ({
      day,
      values: [first, ...(second ? [second] : [])].map((list) => list.find((x) => x.day === day)?.n ?? 0),
    }));
  };
  const orders = sql`${o}`;
  const real = sql`${Order.where(REAL_ORDER)}`;
  const book = sql`${t.ledgerEntries}`;
  const l = t.ledgerEntries;
  const net = (account: string) =>
    sql`coalesce(sum(${l.amount}) filter (where ${l.credit} = ${account}), 0) - coalesce(sum(${l.amount}) filter (where ${l.debit} = ${account}), 0)`;
  const g = t.roleGrants;
  const x = t.tickets;
  const grants = sql`${RoleGrant.where({ role: 'business', $sql: sql`(${g.staffRole} is null or ${g.staffRole} = 'owner')` })}`;
  const support = sql`${Ticket.where(tickets)} and ${x.kind} <> 'dispute'`;
  const done = {
    sales: () =>
      two(at(o.deliveredAt, orders, sql`sum(${o.subtotal})`, sql`${real} and ${o.status} = 'delivered'`)),
    money: () =>
      two(
        at(
          l.at,
          book,
          sql`sum(${l.amount})`,
          sql`${LedgerEntry.where({ ...REAL, type: 'customer_payment' })}`,
        ),
        at(
          l.at,
          book,
          sql.join(
            [
              'commission_revenue',
              'service_fee_revenue',
              'delivery_revenue',
              'ad_revenue',
              'subscription_revenue',
              'rider_cost',
              'payment_cost',
              'promotion_cost',
              'referral_cost',
              'loyalty_cost',
              'refund_loss',
              'delivery_subsidy_cost',
            ].map((a) => sql`(${net(a)})`),
            sql` + `,
          ),
          sql`${LedgerEntry.where(REAL)}`,
        ),
      ),
    deliveries: () =>
      two(
        at(
          o.deliveredAt,
          orders,
          n,
          sql`${real} and ${o.status} = 'delivered' and ${o['address.estate']} is not null`,
        ),
        at(o.updatedAt, orders, n, sql`${real} and ${o.failReason} is not null`),
      ),
    registrations: () =>
      two(
        at(g.createdAt, sql`${g}`, n, grants),
        at(g.decidedAt, sql`${g}`, n, sql`${grants} and ${g.status} = 'approved'`),
      ),
    trips: () =>
      two(
        at(t.jobs.finishedAt, sql`${t.jobs}`, n, sql`${Job.where({ review: false, status: 'completed' })}`),
        at(o.updatedAt, orders, n, sql`${real} and ${o.failReason} is not null`),
      ),
    tickets: () => two(at(x.createdAt, sql`${x}`, n, support), at(x.resolvedAt, sql`${x}`, n, support)),
    customers: () =>
      two(
        at(
          t.accounts.createdAt,
          sql`${t.accounts}`,
          n,
          sql`${Account.where({ deletion: { $exists: false } })}`,
        ),
        at(o.createdAt, orders, sql`count(distinct ${o.customerId})`, real),
      ),
    offers: () => two(at(o.createdAt, orders, n, sql`${real} and jsonb_array_length(${o.promotions}) > 0`)),
    orders: () =>
      two(
        at(o.createdAt, orders, n, real),
        at(o.deliveredAt, orders, n, sql`${real} and ${o.status} = 'delivered'`),
      ),
  }[key];
  return done();
}

/** What one person's dashboard shows. A figure they may not see is left out before it is counted. */
export async function figuresFor(
  { deps, now, days, tickets }: Asked,
  dashboard: Dashboard,
  { sections, powers }: Access,
  layout: { order: string[]; hidden: string[] } | undefined,
): Promise<Pick<AdminDashboard, 'groups' | 'hidden' | 'charts' | 'blocks'>> {
  const { how } = counters({ deps, now, days, tickets });
  const spec = DASHBOARD[dashboard];
  const place = (key: string) => {
    const i = layout?.order.indexOf(key) ?? -1;
    return i < 0 ? Infinity : i;
  };
  const hidden = new Set(layout?.hidden);
  const mine = spec.groups.map((g) => ({
    title: g.title,
    keys: g.widgets.filter((key) => maySeeWidget(key, sections)),
  }));
  const [groups, charts] = await Promise.all([
    Promise.all(
      mine.map(async ({ title, keys }) => ({
        title,
        widgets: await Promise.all(
          keys
            .filter((key) => !hidden.has(key))
            // Those never moved keep their own order, after the ones that were.
            .sort((a, b) => (place(a) === place(b) ? keys.indexOf(a) - keys.indexOf(b) : place(a) - place(b)))
            .map(async (key) => {
              const { label, note, kind, path, section, period, alert } = WIDGETS[key];
              return {
                key,
                label,
                note,
                kind,
                value: await how[key](),
                path: path && sections.includes(section) ? path : null,
                period: Boolean(period),
                alert: Boolean(alert),
              };
            }),
        ),
      })),
    ),
    Promise.all(
      spec.charts
        .filter((key) => sections.includes(DASHBOARD_CHARTS[key].section))
        .map(async (key) => {
          const { label, names, money } = DASHBOARD_CHARTS[key];
          return {
            key,
            label,
            names: [...names],
            money,
            points: await chart(key, Math.max(7, days), tickets, now),
          };
        }),
    ),
  ]);
  return {
    groups: groups.filter((g) => g.widgets.length),
    hidden: mine
      .flatMap((g) => g.keys)
      .filter((key) => hidden.has(key))
      .map((key) => ({ key, label: WIDGETS[key].label })),
    charts,
    blocks: spec.blocks.filter((key) => {
      const { any, ...rest } = BLOCKS[key];
      const power = 'power' in rest ? rest.power : undefined;
      return (!any || any.some((s) => sections.includes(s))) && (!power || powers.includes(power));
    }),
  };
}
