import { type AdminSection, type OrderStatus } from '@kiosk/shared-types';
import { distanceKm, formatMoney, isWithinHours } from '@kiosk/utilities';
import type { AdminNow, AdminProblem } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { countryNow } from '../country';
import { addUp } from '../database/model';
import * as t from '../models';
import { AdminSignIn, AdminUser } from '../models/admin';
import { Case } from '../models/care';
import { Job, LocationPing } from '../models/delivery';
import { LedgerEntry, Payout } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { Incident } from '../models/ops';
import { Payment, Refund, Ticket } from '../models/payments';
import { dayStart, REAL } from './finance';
import { REVENUE, signalsNow } from './insights';
import { dueAt, LATE_AFTER } from './jobs';
import { payeeNames } from './reports';
import { NEAR_KM, TOO_OLD } from './tracking';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REAL_ORDER = { review: { $ne: true } };
export const OPEN: OrderStatus[] = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'rider_assigned',
  'picked_up',
  'on_the_way',
];
/** The shop only sees an order it can be paid for, so one waiting for its money isn't waiting for the shop. */
const PAYABLE = { $or: [{ paymentMethod: 'cash' as const }, { paymentStatus: 'paid' as const }] };
/** A delivery KIOSK's riders do, and none has yet. A shop that delivers itself needs none. */
const FOR_A_RIDER = {
  riderId: { $exists: false },
  'address.estate': { $exists: true },
  'economics.fee': { $exists: true },
  $sql: sql`coalesce(${t.orders.deliveryMode}, 'kiosk_rider') = 'kiosk_rider'`,
};
const ON_THE_ROAD: OrderStatus[] = [
  'accepted',
  'preparing',
  'ready',
  'rider_assigned',
  'picked_up',
  'on_the_way',
];
/** An access key lasts half an hour, so an app that is being used has one from the last half hour. */
export const activeCustomer = (now = new Date()) => ({
  deletion: { $exists: false },
  $sql: sql`exists (select 1 from ${t.sessions} where ${t.sessions.accountId} = ${t.accounts.id}
    and ${t.sessions.activeRole} = 'customer' and ${t.sessions.accessExpiresAt} > ${now})`,
});
/** Approved, taking orders, and inside their opening hours. */
export async function openShops(now = new Date()): Promise<string[]> {
  const shops = await Business.find({ review: false, status: 'active', open: true }).select(
    'opensAt closesAt',
  );
  return shops.filter((b) => isWithinHours(b.opensAt, b.closesAt, now)).map((b) => b.id);
}
/** What each figure counts, and what the list it opens shows. */
export const VIEWS = {
  today: () => ({ ...REAL_ORDER, createdAt: { $gte: dayStart() } }),
  pending: () => ({ ...REAL_ORDER, ...PAYABLE, status: 'pending' as const }),
  kitchen: () => ({ ...REAL_ORDER, status: { $in: ['accepted' as const, 'preparing' as const] } }),
  unassigned: () => ({
    ...REAL_ORDER,
    ...FOR_A_RIDER,
    status: { $in: ['accepted' as const, 'preparing' as const, 'ready' as const] },
  }),
  /** Past the hour customers are promised. Collected orders have no promise. */
  late: (now = new Date()) => ({
    ...REAL_ORDER,
    status: { $in: ON_THE_ROAD },
    'address.estate': { $exists: true },
    $sql: sql`coalesce(${t.orders.deliveryMode}, '') <> 'pickup'
      and coalesce(${t.orders.scheduledFor}, ${t.orders.createdAt}) < ${new Date(now.getTime() - LATE_AFTER)}`,
  }),
  failedPayments: () => ({
    ...REAL,
    status: { $in: ['failed' as const, 'expired' as const] },
    createdAt: { $gte: dayStart() },
  }),
};
const working = { suspended: false };

/** The ten figures at the top. `see` says which this person may have; the rest aren't even counted. */
export async function figuresNow(see: (section: AdminSection) => boolean): Promise<AdminNow['figures']> {
  const now = new Date();
  const today = { $gte: dayStart(0, now) };
  const ask = (section: AdminSection, work: () => PromiseLike<number>) => (see(section) ? work() : null);
  const [
    ordersToday,
    activeDeliveries,
    pendingOrders,
    ridersOnline,
    ridersAvailable,
    businessesOpenNow,
    active,
    gmvToday,
    revenueToday,
    failedPayments,
  ] = await Promise.all([
    ask('orders', () => Order.count(VIEWS.today())),
    ask('orders', () => Job.count({ review: false, status: { $in: ['accepted', 'picked_up'] } })),
    ask('orders', () => Order.count(VIEWS.pending())),
    ask('riders', () => Rider.count({ ...working, status: { $ne: 'offline' } })),
    ask('riders', () => Rider.count({ ...working, status: 'online' })),
    ask('businesses', async () => (await openShops(now)).length),
    ask('customers', () => Account.count(activeCustomer(now))),
    ask('overview', async () => {
      const [row] = await Order.totals<{ n: number }>(
        { n: addUp(t.orders.subtotal) },
        { ...REAL_ORDER, createdAt: today, status: { $nin: ['cancelled', 'rejected'] } },
      );
      return Number(row!.n);
    }),
    ask('finance', async () => {
      const [row] = await LedgerEntry.totals<{ n: number }>({ n: REVENUE }, { ...REAL, at: today });
      return Number(row!.n);
    }),
    ask('transactions', () => Payment.count(VIEWS.failedPayments())),
  ]);
  return {
    ordersToday,
    activeDeliveries,
    pendingOrders,
    ridersOnline,
    ridersAvailable,
    businessesOpen: businessesOpenNow,
    customersActive: active,
    gmvToday,
    revenueToday,
    failedPayments,
  };
}

// ---- What needs a person, one record at a time ----

const minutesSince = (at: Date, now: Date) =>
  Math.max(0, Math.round((now.getTime() - at.getTime()) / MINUTE));
const time = (n: number) =>
  n < 60 ? `${n} min` : n < 2880 ? `${Math.floor(n / 60)} h` : `${Math.floor(n / 1440)} days`;
const WAIT = 15;
const MOVES_WITHIN = 10;
/** About 170 m. Phones that lie still wander less than this. */
const STILL = 0.0015;
const MOST = 20;

/** Orders past the hour customers are promised, the longest first. Collected orders have no promise. */
export async function lateOrders(now = new Date(), limit = MOST): Promise<OrderDoc[]> {
  return Order.find(VIEWS.late(now)).sort({ createdAt: 1 }).limit(limit);
}

/** Incidents that are listed here record by record, so the total isn't repeated. */
const LISTED = [
  'not-accepted',
  'no-rider',
  'not-collected',
  'slow',
  'sos',
  'payments-stuck',
  'payouts-business',
  'payouts-rider',
];

const RECENT = 15_000;
const latest = new Map<string, { at: number; found: AdminProblem[] }>();
/** For the number beside the bell, which is on every page. It may be a few seconds old. */
export async function problemsLately(): Promise<AdminProblem[]> {
  const last = latest.get(countryNow());
  return last && Date.now() - last.at < RECENT ? last.found : problemsNow();
}

export async function problemsNow(now = new Date()): Promise<AdminProblem[]> {
  const before = (minutes: number) => ({ $lt: new Date(now.getTime() - minutes * MINUTE) });
  const [sos, ignored, offered, late, trips, failed, stuck, refunds, payouts, signals, cases, incidents] =
    await Promise.all([
      Ticket.find({ kind: 'safety', status: 'open' }).sort({ createdAt: 1 }).limit(MOST),
      Order.find({
        ...REAL_ORDER,
        ...PAYABLE,
        status: 'pending',
        updatedAt: before(WAIT),
        scheduledFor: { $exists: false },
      })
        .sort({ updatedAt: 1 })
        .limit(MOST),
      Job.find({ review: false, status: 'offered', createdAt: before(WAIT) })
        .sort({ createdAt: 1 })
        .limit(MOST),
      lateOrders(now),
      Job.find({ review: false, status: { $in: ['accepted', 'picked_up'] } }).limit(200),
      Payment.find({
        ...REAL,
        status: { $in: ['failed', 'expired'] },
        orderId: { $exists: true },
        updatedAt: { $gte: new Date(now.getTime() - 2 * HOUR) },
      })
        .sort({ updatedAt: -1 })
        .limit(100),
      Payment.find({ ...REAL, status: 'pending', createdAt: before(5) })
        .sort({ createdAt: 1 })
        .limit(MOST),
      Refund.find({ status: 'requested' }).sort({ createdAt: 1 }).limit(MOST),
      Payout.find({ status: { $in: ['failed', 'unknown'] } })
        .sort({ createdAt: 1 })
        .limit(MOST),
      signalsNow(now),
      Case.find({ subjectKind: 'business', status: { $ne: 'closed' } })
        .sort({ createdAt: 1 })
        .limit(MOST),
      Incident.find({ open: true, key: { $nin: LISTED } }).sort({ openedAt: 1 }),
    ]);

  const shopSignals = signals.filter((s) => s.subject.kind === 'business');
  // A payment that failed matters while the order is still waiting for its money.
  const unpaid = await Order.find({
    ...REAL_ORDER,
    id: { $in: failed.flatMap((p) => p.orderId ?? []) },
    status: 'pending',
    paymentStatus: 'failed',
  });
  const [riders, still, linked, shops, nameOfPayee] = await Promise.all([
    Rider.find({ id: { $in: trips.flatMap((j) => j.riderId ?? []) } }),
    trips.length
      ? LocationPing.totals<{ jobId: string; since: Date; wide: number; high: number }>(
          {
            jobId: sql`${t.locationPings.jobId}`,
            since: sql`min(${t.locationPings.at})`,
            wide: sql`(max(${t.locationPings.location}[0]) - min(${t.locationPings.location}[0]))::float8`,
            high: sql`(max(${t.locationPings.location}[1]) - min(${t.locationPings.location}[1]))::float8`,
          },
          {
            jobId: { $in: trips.map((j) => j.id) },
            at: { $gte: new Date(now.getTime() - (MOVES_WITHIN + 2) * MINUTE) },
          },
          sql`group by 1`,
        )
      : [],
    Order.find({
      id: {
        $in: [
          ...trips.flatMap((j) => j.drops.map((d) => d.orderId)),
          ...offered.flatMap((j) => j.drops.map((d) => d.orderId)),
          ...stuck.flatMap((p) => p.orderId ?? []),
          ...refunds.map((r) => r.orderId),
        ],
      },
    }),
    Business.find({
      id: {
        $in: [
          ...[...ignored, ...late].map((o) => o.businessId),
          ...offered.map((j) => j.businessId),
          ...shopSignals.map((s) => s.subject.id),
          ...cases.map((c) => c.subjectId),
        ],
      },
    }).select('name'),
    payeeNames(payouts),
  ]);
  // The team is the same in every country. Only super admins, and whoever they allow, see these.
  const [locked, odd] = await Promise.all([
    AdminUser.find({ active: true, lockedUntil: { $gt: now } }),
    // A new address alone is common on phone networks, and has its own count on the overview.
    AdminSignIn.find({ odd: /wrong tries/, at: { $gte: new Date(now.getTime() - 24 * HOUR) } }),
  ]);
  const people = await Account.find({ id: { $in: riders.map((r) => r.accountId) } }).select('name');
  const shop = (id: string) => shops.find((b) => b.id === id)?.name ?? 'A business';
  const order = (id: string | undefined) => linked.find((o) => o.id === id);
  const about = (o: { id: string; number: string }) => ({
    kind: 'order' as const,
    id: o.id,
    label: o.number,
  });

  const out: (Omit<AdminProblem, 'since'> & { since: Date })[] = [];
  for (const x of sos)
    out.push({
      key: `sos:${x.id}`,
      level: 'critical',
      title: 'A rider asked for help',
      detail: 'Call them now, then close the request',
      subject: { kind: 'ticket', id: x.id, label: 'Open the request' },
      section: 'support',
      since: x.createdAt,
    });
  for (const o of ignored)
    out.push({
      key: `ignored:${o.id}`,
      level: 'warning',
      title: 'Waiting for the shop to accept',
      detail: `${shop(o.businessId)} hasn’t answered for ${time(minutesSince(o.updatedAt, now))}`,
      subject: about(o),
      section: 'orders',
      since: o.updatedAt,
    });
  for (const j of offered)
    for (const d of j.drops) {
      const o = order(d.orderId);
      if (o && d.status === 'waiting')
        out.push({
          key: `no-rider:${o.id}`,
          level: 'critical',
          title: 'No rider assigned',
          detail: `Ready at ${shop(j.businessId)} for ${time(minutesSince(j.createdAt, now))}`,
          subject: about(o),
          section: 'orders',
          since: j.createdAt,
        });
    }
  const unclaimed = new Set(offered.flatMap((j) => j.drops.map((d) => d.orderId)));
  for (const o of late) {
    if (unclaimed.has(o.id)) continue;
    const due = dueAt(o);
    out.push({
      key: `late:${o.id}`,
      level: minutesSince(due, now) >= 60 ? 'critical' : 'warning',
      title: 'Delivery is late',
      detail: `From ${shop(o.businessId)}, ${time(minutesSince(due, now))} past its time`,
      subject: about(o),
      section: 'orders',
      since: due,
    });
  }
  for (const j of trips) {
    const rider = riders.find((r) => r.id === j.riderId);
    if (!rider || !j.acceptedAt) continue;
    const name = people.find((p) => p.id === rider.accountId)?.name ?? 'A rider';
    const subject = { kind: 'rider' as const, id: rider.id, label: name };
    const seen = rider.lastSeenAt;
    const quiet = now.getTime() - (seen ?? j.acceptedAt).getTime();
    if (quiet > TOO_OLD) {
      out.push({
        key: `silent:${j.id}`,
        level: 'warning',
        title: 'No position from a rider on delivery',
        detail: `${seen ? `Last heard from ${time(minutesSince(seen, now))} ago` : 'Their phone has sent none'}. Location may be off, or the phone is out of signal`,
        subject,
        section: 'riders',
        since: seen ?? j.acceptedAt,
      });
      continue;
    }
    const pings = still.find((p) => p.jobId === j.id);
    if (!pings || !rider.lastLocation || pings.wide > STILL || pings.high > STILL) continue;
    if (minutesSince(pings.since, now) < MOVES_WITHIN) continue;
    // Waiting at the shop or at the door is part of the work.
    const next = j.drops.find((d) => d.status === 'waiting');
    const goal = j.status === 'accepted' ? j.pickup : next?.location;
    if (goal && distanceKm(rider.lastLocation.coordinates, goal.coordinates) <= NEAR_KM) continue;
    out.push({
      key: `still:${j.id}`,
      level: 'warning',
      title: 'A rider hasn’t moved',
      detail: `In the same place for ${MOVES_WITHIN} minutes or more, on a delivery. Call to check they’re all right`,
      subject,
      section: 'riders',
      since: pings.since,
    });
  }
  for (const o of unpaid) {
    const last = failed.find((p) => p.orderId === o.id)!;
    out.push({
      key: `unpaid:${o.id}`,
      level: 'warning',
      title: `${last.method === 'mpesa' ? 'M-Pesa p' : 'P'}ayment failed`,
      detail: `${formatMoney(last.amount)}. The customer can try again until the order is cancelled`,
      subject: about(o),
      section: 'transactions',
      since: last.updatedAt,
    });
  }
  for (const p of stuck) {
    const o = order(p.orderId);
    out.push({
      key: `stuck:${p.id}`,
      level: now.getTime() - p.createdAt.getTime() > WAIT * MINUTE ? 'critical' : 'warning',
      title: 'Payment without an answer',
      detail: `${formatMoney(p.amount)}, started ${time(minutesSince(p.createdAt, now))} ago. KIOSK keeps asking the provider`,
      subject: o ? about(o) : { kind: 'payment', id: p.id, label: 'Open the payment' },
      section: 'transactions',
      since: p.createdAt,
    });
  }
  for (const r of refunds)
    out.push({
      key: `refund:${r.id}`,
      level: 'warning',
      title: 'Refund waiting for a decision',
      detail: `${formatMoney(r.amount)}${order(r.orderId) ? ` for order ${order(r.orderId)!.number}` : ''}`,
      subject: { kind: 'refund', id: r.id, label: 'Open refunds' },
      section: 'refunds',
      since: r.createdAt,
    });
  for (const p of payouts)
    out.push({
      key: `payout:${p.id}`,
      level: 'critical',
      title:
        p.payeeType === 'rider'
          ? 'Rider payout failed'
          : p.payeeType === 'business'
            ? 'Business settlement failed'
            : 'Refund didn’t go out',
      detail: `${formatMoney(p.net)}${p.paymentId ? '' : ` to ${nameOfPayee(p.payeeId)}`}. ${p.status === 'unknown' ? 'Nobody confirmed it, so check the statement before paying again' : 'Open it to see why'}`,
      subject: { kind: 'payout', id: p.id, label: 'Open payouts' },
      section: 'payouts',
      since: p.createdAt,
    });
  for (const s of shopSignals)
    out.push({
      key: `signal:${s.subject.id}:${s.what}`,
      level: 'warning',
      title: 'A shop turns many orders away',
      detail: `${s.count}. ${s.detail}. Ask them why first`,
      subject: { kind: 'business', id: s.subject.id, label: shop(s.subject.id) },
      section: 'businesses',
      since: now,
    });
  for (const c of cases)
    out.push({
      key: `case:${c.id}`,
      level: c.priority === 'urgent' ? 'critical' : 'warning',
      title: 'Open case about a business',
      detail: `${shop(c.subjectId)}: ${c.title}. Nothing is proved until the case is closed`,
      subject: { kind: 'case', id: c.id, label: c.number },
      section: 'safety',
      since: c.createdAt,
    });
  for (const i of incidents)
    out.push({
      key: `incident:${i.id}`,
      level: i.level,
      title: i.title,
      detail: i.detail,
      subject: null,
      section: i.section,
      since: i.openedAt,
    });
  for (const u of locked)
    out.push({
      key: `locked:${u.id}`,
      level: 'warning',
      title: 'An administrator’s account is locked',
      detail: `${u.name}: 5 wrong tries in a row. Ask them if it was them before you do anything`,
      subject: { kind: 'staff', id: u.id, label: 'Open the account' },
      section: 'admins',
      since: u.updatedAt,
    });
  for (const s of odd)
    out.push({
      key: `sign-in:${s.id}`,
      level: 'warning',
      title: 'Check a sign-in to the console',
      detail: `${s.email}: ${s.odd!.toLowerCase()}. It may well be them. Ask, and sign them out if not`,
      subject: { kind: 'staff', id: s.adminUserId!, label: 'Open the account' },
      section: 'admins',
      since: s.at,
    });
  const found = out
    .sort(
      (a, b) =>
        Number(b.level === 'critical') - Number(a.level === 'critical') ||
        a.since.getTime() - b.since.getTime(),
    )
    .map((p) => ({ ...p, since: p.since.toISOString() }));
  latest.set(countryNow(), { at: Date.now(), found });
  return found;
}
