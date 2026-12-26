import { RISK_RULE_KEYS, RISK_RULES, type RiskRuleKey, type RiskSubject } from '@kiosk/shared-types';
import type { ConfigOf } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { Deps } from '../app';
import { isDuplicate, rows } from '../db';
import * as t from '../models';
import { AuditLog } from '../models/admin';
import { Counter } from '../models/commerce';
import { Account, SignInEvent } from '../models/identity';
import { Order } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { RiskEvent } from '../models/recipients';
import { PriceChange, RiskAssessment, type RiskSign } from '../models/trust';
import { ownKey } from '../country';
import { configAt } from './config';
import { TURNED_AWAY } from './orders';
import { markOf } from './sign-in-guard';

/**
 * Counts the warning signs and adds them up for each person, shop, rider and member of staff. It writes down who may be
 * worth a look and why, and does nothing else: it never stops, charges, closes or refuses. A person reads it, looks at
 * what happened, and only they can act, on another page, with a reason that is kept.
 */
const DAY = 86_400_000;
const o = t.orders;
const REAL = { review: { $ne: true } };
interface Hit {
  id: string;
  n: number;
}
const count = sql`count(*)`;
const from = (least: number) => sql`group by 1 having count(*) >= ${least} order by 2 desc limit 200`;

/** Each rule is one question to the database: who, and how many times, since then. */
type Count = (since: Date, least: number, deps: Deps) => Promise<Hit[]>;
const COUNT: Record<RiskRuleKey, Count> = {
  many_orders: (since, least) =>
    Order.totals<Hit>(
      { id: sql`${o.customerId}`, n: count },
      { ...REAL, createdAt: { $gte: since } },
      from(least),
    ),
  cancels: (since, least) =>
    // Only their own doing: a shop that refuses, and a payment that never came, aren't.
    rows(sql`select ${o.customerId} as id, count(*) as n from ${o} join ${t.orderEvents} e on e.order_id = ${o.id}
      and e.kind = 'status' and e.value = 'cancelled' and e.by_kind = 'customer'
      where ${Order.where({ ...REAL, status: 'cancelled', createdAt: { $gte: since } })} ${from(least)}`),
  refund_asks: (since, least) =>
    rows(sql`select ${o.customerId} as id, count(*) as n from ${t.refunds} join ${o} on ${o.id} = ${t.refunds.orderId}
      where ${Refund.where({ kind: 'complaint', askedBy: { $exists: false }, createdAt: { $gte: since } })} ${from(least)}`),
  refused_cash: (since, least) =>
    Order.totals<Hit>(
      { id: sql`${o.customerId}`, n: count },
      {
        ...REAL,
        createdAt: { $gte: since },
        paymentMethod: 'cash',
        failReason: { $in: ['no_answer', 'refused', 'no_cash'] },
      },
      from(least),
    ),
  failed_payments: (since, least) =>
    rows(sql`select ${o.customerId} as id, count(*) as n from ${t.payments} join ${o} on ${o.id} = ${t.payments.orderId}
      where ${Payment.where({ simulated: false, status: { $in: ['failed', 'expired'] }, createdAt: { $gte: since } })} ${from(least)}`),
  disputes_lost: (since, least) =>
    Ticket.totals<Hit>(
      { id: sql`${t.tickets.accountId}`, n: count },
      { role: 'customer', kind: 'dispute', decision: 'not_upheld', resolvedAt: { $gte: since }, ...STANDS },
      from(least),
    ),
  shared_phone: async (since, least, deps) =>
    (await onOnePhone(since, least, deps)).flatMap(({ ids, n }) => ids.map((id) => ({ id, n }))),
  same_door: async (since, least, deps) => {
    const hits: Hit[] = [];
    for (const { ids } of await onOnePhone(since, 2, deps)) {
      const [found] = await rows<{
        n: number;
        people: number;
      }>(sql`select count(*) as n, count(distinct ${o.customerId}) as people
        from ${o} where ${Order.where({ ...REAL, customerId: { $in: ids }, createdAt: { $gte: since } })}
        and (${o.failReason} is not null or exists (select 1 from ${t.refunds} where ${t.refunds.orderId} = ${o.id} and ${t.refunds.kind} = 'complaint'))`);
      if (found && found.n >= least && found.people > 1) hits.push(...ids.map((id) => ({ id, n: found.n })));
    }
    return hits;
  },
  own_shop: (since, least) =>
    rows(sql`select ${o.customerId} as id, count(*) as n from ${o}
      where ${Order.where({ ...REAL, createdAt: { $gte: since }, status: 'delivered' })}
        and exists (select 1 from ${t.roleGrants} where ${t.roleGrants.accountId} = ${o.customerId}
          and (${t.roleGrants.businessId} = ${o.businessId} or ${t.roleGrants.riderId} = ${o.riderId})) ${from(least)}`),
  turned_away: (since, least) =>
    Order.totals<Hit>(
      { id: sql`${o.businessId}`, n: count },
      { ...REAL, createdAt: { $gte: since }, $sql: TURNED_AWAY },
      from(least),
    ),
  price_jumps: (since, least) =>
    PriceChange.totals<Hit>(
      { id: sql`${t.priceChanges.businessId}`, n: count },
      { jump: true, at: { $gte: since } },
      from(least),
    ),
  complaints: (since, least) =>
    rows(sql`select ${o.businessId} as id, count(*) as n from ${t.refunds} join ${o} on ${o.id} = ${t.refunds.orderId}
      where ${Refund.where({ kind: 'complaint', createdAt: { $gte: since } })} ${from(least)}`),
  shop_at_fault: (since, least) => atFault('business', o.businessId, since, least),
  failed_drops: (since, least) =>
    Order.totals<Hit>(
      { id: sql`${o.riderId}`, n: count },
      { ...REAL, createdAt: { $gte: since }, failReason: { $exists: true }, riderId: { $exists: true } },
      from(least),
    ),
  gps_jumps: (since, least) => riderSigns(['gps_jump'], since, least),
  fake_gps: (since, least) => riderSigns(['gps_fake'], since, least),
  far_finishes: (since, least) => riderSigns(['far_finish', 'far_pickup'], since, least),
  no_pin: (since, least) =>
    Order.totals<Hit>(
      { id: sql`${o.riderId}`, n: count },
      {
        ...REAL,
        createdAt: { $gte: since },
        status: 'delivered',
        riderId: { $exists: true },
        proofPhotoKey: { $exists: true },
      },
      from(least),
    ),
  said_missing: (since, least) =>
    rows(sql`select ${o.riderId} as id, count(distinct ${o.id}) as n from ${t.tickets} join ${o} on ${o.id} = ${t.tickets.orderId}
      where ${Ticket.where({ category: 'not_received', kind: 'dispute', role: 'customer', sideOf: { $exists: false }, decision: { $nin: ['not_upheld', 'withdrawn'] }, createdAt: { $gte: since } })}
      and ${o.riderId} is not null group by 1 having count(distinct ${o.id}) >= ${least} order by 2 desc limit 200`),
  same_three: (since, least) =>
    rows(sql`select rider as id, max(n) as n from (
        select ${o.riderId} as rider, count(*) as n, sum(count(*)) over (partition by ${o.businessId}, ${o.customerId}) as of
        from ${o} where ${Order.where({ ...REAL, createdAt: { $gte: since }, status: 'delivered', riderId: { $exists: true } })}
        group by ${o.businessId}, ${o.customerId}, ${o.riderId}) three
      where n >= ${least} and n >= of * 0.8 group by 1 order by 2 desc limit 200`),
  refused_actions: (since, least) =>
    AuditLog.totals<Hit>(
      { id: sql`${t.auditLogs.actorId}`, n: count },
      { outcome: 'denied', actorId: { $exists: true }, at: { $gte: since } },
      from(least),
    ),
  refunds_to_one: (since, least) =>
    rows(sql`select staff as id, max(n) as n from (
        select ${t.refunds.decidedBy} as staff, count(*) as n from ${t.refunds} join ${o} on ${o.id} = ${t.refunds.orderId}
        where ${Refund.where({ status: { $in: ['approved', 'paid'] }, kind: 'complaint', decidedBy: { $exists: true }, updatedAt: { $gte: since } })}
        group by ${t.refunds.decidedBy}, ${o.customerId}) pairs
      where n >= ${least} group by 1 order by 2 desc limit 200`),
  same_two: async (since, least) => {
    const r = t.refunds;
    const pairs = await rows<{ asked: string; decided: string; n: number }>(sql`
      select ${r.askedBy} as asked, ${r.decidedBy} as decided, count(*) as n from ${r}
      where ${Refund.where({ status: { $in: ['approved', 'paid'] }, askedBy: { $exists: true }, decidedBy: { $exists: true }, updatedAt: { $gte: since } })}
      group by 1, 2 having count(*) >= ${least} order by 3 desc limit 100`);
    return pairs.flatMap(({ asked, decided, n }) => [asked, decided].map((id) => ({ id, n })));
  },
  private_details: (since, least) =>
    AuditLog.totals<Hit>(
      { id: sql`${t.auditLogs.actorId}`, n: count },
      { sensitive: true, actorId: { $exists: true }, at: { $gte: since } },
      from(least),
    ),
};

/** A decision that was overturned on appeal counts against nobody. */
const STANDS = {
  $sql: sql`not exists (select 1 from tickets again where again.appeal_of = ${t.tickets.id} and again.decision in ('upheld', 'partly'))`,
};
const atFault = (who: 'business', id: typeof o.businessId, since: Date, least: number): Promise<Hit[]> =>
  rows(sql`select ${id} as id, count(distinct ${o.id}) as n from ${t.tickets} join ${o} on ${o.id} = ${t.tickets.orderId}
    where ${Ticket.where({ kind: 'dispute', atFault: who, sideOf: { $exists: false }, resolvedAt: { $gte: since }, ...STANDS })}
    group by 1 having count(distinct ${o.id}) >= ${least} order by 2 desc limit 200`);
const riderSigns = (
  kinds: ('gps_fake' | 'gps_jump' | 'far_finish' | 'far_pickup')[],
  since: Date,
  least: number,
): Promise<Hit[]> =>
  rows(sql`select ${t.riders.id} as id, count(*) as n from ${t.riskEvents} join ${t.riders} on ${t.riders.accountId} = ${t.riskEvents.accountId}
    where ${RiskEvent.where({ kind: { $in: kinds }, at: { $gte: since } })}
      and (${t.riskEvents.outcome} is null or ${t.riskEvents.outcome} <> 'innocent') ${from(least)}`);

/** Accounts that signed in on one phone. Sign-ins keep a mark of the number, not the number. */
async function onOnePhone(since: Date, least: number, deps: Deps): Promise<{ ids: string[]; n: number }[]> {
  const e = t.signInEvents;
  const phones = await SignInEvent.totals<{ value: string; marks: string[] }>(
    { value: sql`${e.deviceHash}`, marks: sql`array_agg(distinct ${e.phoneHash})` },
    { kind: 'verified', deviceHash: { $exists: true }, at: { $gte: since } },
    sql`group by 1 having count(distinct ${e.phoneHash}) >= ${least} order by count(distinct ${e.phoneHash}) desc limit 50`,
  );
  const wanted = new Set(phones.flatMap((p) => p.marks));
  if (!wanted.size) return [];
  const known = new Map<string, string>();
  for (const a of await Account.find({ deletion: { $exists: false } }).select('phone')) {
    const mark = markOf(deps, a.phone);
    if (wanted.has(mark)) known.set(mark, a.id);
  }
  return phones.map((p) => ({ n: p.marks.length, ids: p.marks.flatMap((m) => known.get(m) ?? []) }));
}

type Rules = ConfigOf<'risk'>;
/** What one sign adds: its points at the number it is noticed from, and up to double as the number grows. */
export const pointsFor = (n: number, rule: { from: number; points: number }): number =>
  Math.round(Math.min(rule.points * 2, (rule.points * n) / rule.from));
/** Out of 100. One kind of sign alone never reaches `high`, however often it was counted. */
export function scoreOf(signs: Pick<RiskSign, 'points'>[], { high }: Pick<Rules, 'high'>): number {
  const sum = Math.min(
    100,
    signs.reduce((all, s) => all + s.points, 0),
  );
  return signs.length > 1 ? sum : Math.min(sum, high - 1);
}
export const levelOf = (score: number, { look, high }: Pick<Rules, 'look' | 'high'>) =>
  score >= high ? ('high' as const) : score >= look ? ('look' as const) : ('low' as const);

/** Every sign there is now, for everyone it was counted for. */
export async function countSigns(deps: Deps, rules: Rules, now = new Date()) {
  const found = new Map<string, { kind: RiskSubject; id: string; signs: RiskSign[] }>();
  for (const rule of RISK_RULE_KEYS) {
    const { on, from: least, points } = rules.rules[rule];
    if (!on) continue;
    const { about, days } = RISK_RULES[rule];
    const best = new Map<string, number>();
    for (const { id, n } of await COUNT[rule](new Date(now.getTime() - days * DAY), least, deps))
      best.set(id, Math.max(best.get(id) ?? 0, Number(n)));
    for (const [id, n] of best) {
      const key = `${about}:${id}`;
      const one = found.get(key) ?? { kind: about, id, signs: [] };
      one.signs.push({ rule, count: n, from: least, days, points: pointsFor(n, { from: least, points }) });
      found.set(key, one);
    }
  }
  return [...found.values()];
}

/** Whether there is anything a person hasn't already looked at: another sign, or half as many again. */
export const isNews = (signs: RiskSign[], seen: RiskSign[]): boolean =>
  signs.some((s) => {
    const before = seen.find((x) => x.rule === s.rule);
    return !before || s.count >= Math.max(before.count + 1, before.count * 1.5);
  });

export const LAST_RUN = 'risk-last-run';
/**
 * Brings the list up to date. An open entry follows its signs, and stays until somebody writes down what they made of
 * it. After that it comes back only with something new. Returns how many are open.
 */
export async function assess(deps: Deps, now = new Date()): Promise<number> {
  const rules = await configAt('risk', now);
  if (!rules.on) return 0;
  for (const { kind, id, signs } of await countSigns(deps, rules, now)) {
    const score = scoreOf(signs, rules);
    const subject = { subjectKind: kind, subjectId: id };
    const [open, last] = await Promise.all([
      RiskAssessment.findOne({ ...subject, outcome: { $exists: false } }),
      RiskAssessment.findOne({ ...subject, outcome: { $exists: true } }).sort({ reviewedAt: -1 }),
    ]);
    if (open) {
      await RiskAssessment.updateOne(
        { id: open.id, outcome: { $exists: false } },
        // It never quietly gets smaller: whoever looks sees the most there was.
        { $set: { seenAt: now, ...(score >= open.score && { score, signs }) } },
      );
      continue;
    }
    if (score < rules.look) continue;
    const longest = Math.max(...signs.map((s) => s.days)) * DAY;
    if (last && now.getTime() - last.reviewedAt!.getTime() < longest && !isNews(signs, last.signs)) continue;
    try {
      await RiskAssessment.create({ ...subject, score, signs, seenAt: now });
    } catch (err) {
      // Another server got there first.
      if (!isDuplicate(err)) throw err;
    }
  }
  await Counter.updateOne(
    { id: ownKey(LAST_RUN) },
    { $set: { value: Math.floor(now.getTime() / 1000) } },
    { upsert: true },
  );
  return RiskAssessment.count({ outcome: { $exists: false } });
}
export async function lastRun(): Promise<string | null> {
  const row = await Counter.findOne({ id: ownKey(LAST_RUN) });
  return row ? new Date(row.value * 1000).toISOString() : null;
}
