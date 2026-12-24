import type { OrderStatus, Subject } from '@kiosk/shared-types';
import { maskPhone } from '@kiosk/utilities';
import { sql, type SQL } from 'drizzle-orm';
import type { Deps } from '../app';
import { rows } from '../database/model';
import * as t from '../models';
import { Account, Session, SignInEvent } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { markOf } from './sign-in-guard';

const DAY = 86_400_000;
const o = t.orders;
const REAL_ORDER = { review: { $ne: true } };

// ---- How orders are moving ----

/** Minutes an order may spend at a step before someone should look. */
const LIMIT: Partial<Record<OrderStatus, number>> = {
  pending: 15,
  accepted: 30,
  preparing: 60,
  ready: 30,
  rider_assigned: 45,
  picked_up: 30,
  on_the_way: 180,
};
export const FLOW_DAYS = 30;
/** Fewer orders than this say nothing about a shop or a rider. */
export const LEAST = 10;
/** Fewer shops or riders than this have no middle worth comparing with. */
const LEAST_PEERS = 5;

const middleOf = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return Number.isInteger(half) ? (sorted[half - 1]! + sorted[half]!) / 2 : sorted[Math.floor(half)]!;
};
const tidy = (n: number) => Math.round(n * 10) / 10;

export async function orderFlow(now = new Date()) {
  const since = new Date(now.getTime() - FLOW_DAYS * DAY);
  /** When it reached the step it is at. */
  const reached = sql`coalesce((${o.history} -> -1 ->> 'at')::timestamptz, ${o.createdAt})`;
  // An order waiting for its time or its money isn't late, and the shop hasn't seen it.
  const moving = {
    ...REAL_ORDER,
    status: { $in: Object.keys(LIMIT) as OrderStatus[] },
    $sql: sql`not (${o.status} = 'pending' and (${o.scheduledFor} is not null or (${o.paymentMethod} <> 'cash' and ${o.paymentStatus} <> 'paid')))`,
  };
  const accepted = sql`(select min((h ->> 'at')::timestamptz) from jsonb_array_elements(${o.history}) h where h ->> 'status' = 'accepted')`;
  const recent = { ...REAL_ORDER, createdAt: { $gte: since } };
  const [open, reasons, shops, riders] = await Promise.all([
    rows<{ id: string; number: string; status: OrderStatus; businessId: string; minutes: number }>(sql`
      select ${o.id} as id, ${o.number} as number, ${o.status} as status, ${o.businessId} as "businessId",
        greatest(0, extract(epoch from ${now}::timestamptz - ${reached}) / 60)::float8 as minutes
      from ${o} where ${Order.where(moving)} order by 5 desc limit 5000`),
    Order.totals<{ how: string; reason: string; orders: number }>(
      {
        how: sql`case when ${o.failReason} is not null then 'Not handed over' when ${o.status} = 'rejected' then 'Turned down by the shop' else 'Cancelled' end`,
        reason: sql`coalesce(replace(${o.failReason}, '_', ' '), ${o.closeReason}, 'No reason given')`,
        orders: sql`count(*)`,
      },
      {
        ...recent,
        $or: [{ status: { $in: ['cancelled', 'rejected'] } }, { failReason: { $exists: true } }],
      },
      sql`group by 1, 2 order by 3 desc`,
    ),
    Order.totals<{ id: string; n: number; turned: number; minutes: number | null }>(
      {
        id: sql`${o.businessId}`,
        n: sql`count(*)`,
        turned: sql`count(*) filter (where ${o.status} in ('rejected', 'cancelled') and ${o.closeReason} is not null and ${o.failReason} is null)`,
        minutes: sql`(percentile_cont(0.5) within group (order by extract(epoch from ${accepted} - ${o.createdAt}) / 60) filter (where ${o.scheduledFor} is null and ${accepted} is not null))::float8`,
      },
      recent,
      sql`group by 1 having count(*) >= ${LEAST}`,
    ),
    Order.totals<{ id: string; n: number; failed: number }>(
      { id: sql`${o.riderId}`, n: sql`count(*)`, failed: sql`count(${o.failReason})` },
      { ...recent, riderId: { $exists: true } },
      sql`group by 1 having count(*) >= ${LEAST}`,
    ),
  ]);

  type Far = { kind: 'business' | 'rider'; id: string; of: number; value: number };
  const far = (what: string, unit: 'pct' | 'minutes', list: Far[]) => {
    if (list.length < LEAST_PEERS) return [];
    const middle = middleOf(list.map((x) => x.value));
    return list
      .filter((x) => x.value >= middle * 2 && x.value - middle >= 10)
      .map(({ kind, id, of, value }) => ({
        subject: { kind, id },
        what,
        unit,
        of,
        value: tidy(value),
        middle: tidy(middle),
      }));
  };
  const share = (part: number, of: number) => (part / of) * 100;
  const outliers = [
    ...far(
      'Orders turned away',
      'pct',
      shops.map((s) => ({ kind: 'business', id: s.id, of: s.n, value: share(s.turned, s.n) })),
    ),
    ...far(
      'Time to accept an order',
      'minutes',
      shops.flatMap((s) =>
        s.minutes === null ? [] : [{ kind: 'business' as const, id: s.id, of: s.n, value: s.minutes }],
      ),
    ),
    ...far(
      'Deliveries that failed',
      'pct',
      riders.map((r) => ({ kind: 'rider', id: r.id, of: r.n, value: share(r.failed, r.n) })),
    ),
  ];
  const late = open.filter((x) => x.minutes > LIMIT[x.status]!).slice(0, 50);
  const name = await namesOf([
    ...outliers.map((x) => x.subject),
    ...late.map((x) => ({ kind: 'business' as const, id: x.businessId })),
  ]);
  return {
    states: (Object.entries(LIMIT) as [OrderStatus, number][]).map(([status, limit]) => {
      const at = open.filter((x) => x.status === status).map((x) => x.minutes);
      return {
        status,
        orders: at.length,
        middle: at.length ? tidy(middleOf(at)) : 0,
        oldest: tidy(at[0] ?? 0),
        limit,
        stuck: at.filter((m) => m > limit).length,
      };
    }),
    stuck: late.map((x) => ({
      id: x.id,
      number: x.number,
      status: x.status,
      minutes: Math.round(x.minutes),
      business: { kind: 'business' as const, id: x.businessId, name: name('business', x.businessId) },
    })),
    days: FLOW_DAYS,
    ended: { orders: reasons.reduce((sum, r) => sum + r.orders, 0), reasons: reasons.slice(0, 25) },
    outliers: outliers.map((x) => ({
      ...x,
      subject: { ...x.subject, name: name(x.subject.kind, x.subject.id) },
    })),
    least: LEAST,
  };
}

/** What to call shops, riders and customers in a list. */
async function namesOf(records: { kind: Subject; id: string }[]) {
  const ids = (kind: Subject) => records.filter((r) => r.kind === kind).map((r) => r.id);
  const [shops, riders] = await Promise.all([
    Business.find({ id: { $in: ids('business') } }).select('name'),
    Rider.find({ id: { $in: ids('rider') } }),
  ]);
  const people = await Account.find({ id: { $in: [...ids('customer'), ...riders.map((r) => r.accountId)] } });
  return (kind: Subject, id: string) => {
    if (kind === 'business') return shops.find((s) => s.id === id)?.name ?? 'A business';
    const account = kind === 'rider' ? riders.find((r) => r.id === id)?.accountId : id;
    return people.find((p) => p.id === account)?.name || 'No name';
  };
}

// ---- Records that share something ----

interface Shared {
  what: string;
  shared: string;
  innocent: string;
  records: { kind: Subject; id: string; name: string; detail: string }[];
}
const hide = (value: string) => `${'•'.repeat(Math.max(0, value.length - 3))}${value.slice(-3)}`;
/** Phones that signed in to at least this many numbers. Two is a family. */
const NUMBERS_ON_A_PHONE = 3;

/**
 * Shops, riders and people with a detail in common. Every one of them has an innocent explanation, and the answer
 * says what it is: a person looks, and decides.
 */
export async function sharedDetails(deps: Deps): Promise<Shared[]> {
  const b = t.businesses;
  const together = (detail: SQL) =>
    rows<{ value: string; ids: string[] }>(sql`
      select ${detail} as value, array_agg(${b.id} order by ${b.createdAt}) as ids from ${b}
      where ${Business.where({ review: false })} and ${detail} is not null
      group by 1 having count(distinct coalesce(${b.parentId}, ${b.id})) > 1 order by count(*) desc limit 20`);
  const [tills, pins, phones, plates, devices] = await Promise.all([
    together(sql`${b.tillKind} || ' ' || ${b.till}`),
    together(sql`upper(${b.kraPin})`),
    together(sql`${b.phone}`),
    rows<{ value: string; ids: string[] }>(sql`
      select upper(replace(${t.riders.plate}, ' ', '')) as value, array_agg(${t.riders.id}) as ids from ${t.riders}
      where ${Rider.where({ plate: { $exists: true } })} group by 1 having count(*) > 1 limit 20`),
    SignInEvent.totals<{ value: string; marks: string[] }>(
      {
        value: sql`${t.signInEvents.deviceHash}`,
        marks: sql`array_agg(distinct ${t.signInEvents.phoneHash})`,
      },
      { kind: 'verified', deviceHash: { $exists: true } },
      sql`group by 1 having count(distinct ${t.signInEvents.phoneHash}) >= ${NUMBERS_ON_A_PHONE} order by count(distinct ${t.signInEvents.phoneHash}) desc limit 20`,
    ),
  ]);
  // The history holds numbers only as hashes, so it can say which of the people signed in now they belong to.
  const wanted = new Set(devices.flatMap((d) => d.marks));
  const known = new Map<string, { id: string; name: string; phone: string }>();
  if (wanted.size) {
    const signedIn = await Session.find({}).distinct('accountId');
    for (const p of await Account.find({ id: { $in: signedIn }, deletion: { $exists: false } }).select(
      'name phone',
    )) {
      const mark = markOf(deps, p.phone);
      if (wanted.has(mark))
        known.set(mark, { id: p.id, name: p.name || 'No name', phone: maskPhone(p.phone) });
    }
  }
  const [shops, riders] = await Promise.all([
    Business.find({ id: { $in: [...tills, ...pins, ...phones].flatMap((x) => x.ids) } }),
    Rider.find({ id: { $in: plates.flatMap((x) => x.ids) } }),
  ]);
  const name = await namesOf(riders.map((r) => ({ kind: 'rider' as const, id: r.id })));
  const shopRecords = (ids: string[]) =>
    ids.flatMap((id) => {
      const s = shops.find((x) => x.id === id);
      return s
        ? [
            {
              kind: 'business' as const,
              id,
              name: s.name,
              detail: `${s.estate}, ${s.status}${s.parentId ? ', a branch' : ''}`,
            },
          ]
        : [];
    });
  return [
    ...tills.map((x) => ({
      what: 'Paid to the same Till',
      shared: `${x.value.split(' ')[0] === 'paybill' ? 'Paybill' : 'Till'} ${hide(x.value.split(' ')[1]!)}`,
      innocent: 'One owner with several shops, or a shared bank Paybill.',
      records: shopRecords(x.ids),
    })),
    ...pins.map((x) => ({
      what: 'The same KRA PIN',
      shared: hide(x.value),
      innocent: 'One owner with several shops that aren’t set up as branches.',
      records: shopRecords(x.ids),
    })),
    ...phones.map((x) => ({
      what: 'The same shop phone',
      shared: maskPhone(x.value),
      innocent: 'A family business, or shops next to each other that share a phone.',
      records: shopRecords(x.ids),
    })),
    ...plates.map((x) => ({
      what: 'The same number plate',
      shared: x.value,
      innocent: 'Two riders who share a motorbike in shifts.',
      records: x.ids.map((id) => {
        const r = riders.find((y) => y.id === id)!;
        return {
          kind: 'rider' as const,
          id,
          name: name('rider', id),
          detail: `${r.estate}${r.suspended ? ', suspended' : ''}`,
        };
      }),
    })),
    ...devices.map((d) => {
      const people = d.marks.flatMap((m) => known.get(m) ?? []);
      return {
        what: `${d.marks.length} numbers signed in on one phone`,
        shared: `${people.length} of them signed in now`,
        innocent: 'A family phone, a phone shop, or an agent helping people sign up.',
        records: people.map((p) => ({ kind: 'customer' as const, id: p.id, name: p.name, detail: p.phone })),
      };
    }),
  ];
}
