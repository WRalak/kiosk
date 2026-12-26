import { GPS_RISKS } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import * as t from '../models';
import { Account } from '../models/identity';
import { Order } from '../models/marketplace';
import { OrderChange, RiskEvent } from '../models/recipients';

const DAY = 86_400_000;
export const RISK_DAYS = 30;
/** Fewer than this is ordinary life. */
const PEOPLE = 8;
const BUYERS = 4;
const FAILS = 3;

/** Orders for other people over the last month, and what stands out. Every line has an ordinary explanation too. */
export async function recipientWatch(view: 'open' | 'all', now = new Date()) {
  const o = t.orders;
  const since = { $gte: new Date(now.getTime() - RISK_DAYS * DAY) };
  const recent = { review: false, 'recipient.version': { $exists: true }, createdAt: since };
  const people = sql`${o['recipient.phoneHash']}`;
  const [[counts], changed, waiting, events, many, targets, fails] = await Promise.all([
    Order.totals<{ orders: number; gifts: number; delivered: number; failed: number }>(
      {
        orders: sql`count(*)`,
        gifts: sql`count(*) filter (where ${o['recipient.gift']})`,
        delivered: sql`count(*) filter (where ${o.status} = 'delivered')`,
        failed: sql`count(${o.failReason})`,
      },
      recent,
    ),
    OrderChange.count({ at: since }),
    RiskEvent.count({ kind: { $nin: GPS_RISKS }, outcome: { $exists: false } }),
    RiskEvent.find({ kind: { $nin: GPS_RISKS }, ...(view === 'open' && { outcome: { $exists: false } }) })
      .sort({ at: -1 })
      .limit(100),
    Order.totals<{ id: string; people: number; n: number }>(
      { id: sql`${o.customerId}`, people: sql`count(distinct ${people})`, n: sql`count(*)` },
      recent,
      sql`group by 1 having count(distinct ${people}) >= ${PEOPLE} order by 2 desc limit 20`,
    ),
    Order.totals<{ ids: string[]; n: number }>(
      { ids: sql`array_agg(distinct ${o.customerId})`, n: sql`count(*)` },
      { ...recent, 'recipient.phoneHash': { $exists: true } },
      sql`group by ${o['recipient.phoneHash']} having count(distinct ${o.customerId}) >= ${BUYERS} order by count(distinct ${o.customerId}) desc limit 20`,
    ),
    Order.totals<{ id: string; failed: number; n: number }>(
      { id: sql`${o.customerId}`, failed: sql`count(${o.failReason})`, n: sql`count(*)` },
      recent,
      sql`group by 1 having count(${o.failReason}) >= ${FAILS} order by 2 desc limit 20`,
    ),
  ]);
  const ids = [
    ...events.map((e) => e.accountId),
    ...many.map((m) => m.id),
    ...targets.flatMap((x) => x.ids),
    ...fails.map((f) => f.id),
  ];
  const [accounts, orders] = await Promise.all([
    Account.find({ id: { $in: ids } }).select('name'),
    Order.find({ id: { $in: events.flatMap((e) => e.orderId ?? []) } }).select('number'),
  ]);
  const customer = (id: string) => ({ id, name: accounts.find((a) => a.id === id)?.name || 'No name' });
  return {
    days: RISK_DAYS,
    counts: { ...counts!, changed, waiting },
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      at: e.at.toISOString(),
      detail: e.detail,
      customer: customer(e.accountId),
      order: e.orderId
        ? { id: e.orderId, number: orders.find((x) => x.id === e.orderId)?.number ?? '' }
        : null,
      outcome: e.outcome ?? null,
      note: e.note ?? null,
      reviewedBy: e.reviewedBy ?? null,
    })),
    patterns: [
      ...many.map((m) => ({
        what: 'One buyer, many people',
        detail: `${m.people} people in ${m.n} orders`,
        innocent: 'An office, a church, or someone who organises events.',
        customers: [customer(m.id)],
      })),
      ...targets.map((x) => ({
        what: 'One number, many buyers',
        detail: `${x.ids.length} buyers in ${x.n} orders`,
        innocent: 'A birthday, a new baby, or a guard who takes in deliveries for a whole building.',
        customers: x.ids.slice(0, 10).map(customer),
      })),
      ...fails.map((f) => ({
        what: 'Deliveries to other people that keep failing',
        detail: `${f.failed} of ${f.n} failed`,
        innocent: 'Relatives who are hard to reach, or homes that are hard to find.',
        customers: [customer(f.id)],
      })),
    ],
  };
}
