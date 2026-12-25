import { sql, type SQL } from 'drizzle-orm';
import { addUp, like, localDay, rows, type Filter } from '../database/model';
import * as t from '../models';
import { aheadBy, localTime, maskPhone } from '@kiosk/utilities';
import { CATEGORIES } from '@kiosk/shared-types';
import { REPORTS, type Profitability, type ReportFilters, type ReportKey } from '@kiosk/validation';
import { AdminSignIn, AdminUser, AuditLog } from '../models/admin';
import { Promotion } from '../models/commerce';
import { Job } from '../models/delivery';
import {
  LEDGER_ACCOUNTS,
  LedgerEntry,
  Payout,
  Referral,
  type LedgerAccount,
  type LedgerType,
} from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Payment, Refund } from '../models/payments';
import { lastContacts, NEVER_ORDERED } from './contacts';
import { deviceName } from './device-name';
import { roleNames } from './permissions';
import { dayStart, toCsv } from './finance';

const l = t.ledgerEntries;
const DELIVERED = sql`${t.orders.status} = 'delivered'`;
const howMany = (only: SQL) => sql`count(*) filter (where ${only})`;
const DAY = 86_400_000;
export const kenyaTime = (d: Date | null | undefined) =>
  d ? localTime(d).toISOString().slice(0, 16).replace('T', ' ') : '';
const dayOf = (d: Date) => kenyaTime(d).slice(0, 10);

export interface Range {
  from: Date;
  to: Date;
}
export function rangeOf(f: ReportFilters): Range {
  const to = f.to ? new Date(f.to) : new Date();
  return { from: f.from ? new Date(f.from) : dayStart(29, to), to };
}

/** The same filters, applied to orders. Reviewer orders are never real business. */
async function orderFilter(f: ReportFilters): Promise<Filter<typeof t.orders>> {
  const businesses = f.category && (await Business.find({ category: f.category }).distinct('id'));
  return {
    review: { $ne: true },
    ...(f.businessId && { businessId: f.businessId }),
    ...(businesses && !f.businessId && { businessId: { $in: businesses } }),
    ...(f.businessId && businesses && { $and: [{ businessId: { $in: businesses } }] }),
    ...(f.riderId && { riderId: f.riderId }),
    ...(f.customerId && { customerId: f.customerId }),
    ...(f.estate && { 'address.estate': f.estate }),
    ...(f.paymentMethod && { paymentMethod: f.paymentMethod }),
    ...(f.status && { status: f.status }),
  };
}
const narrowed = ({ from: _from, to: _to, ...rest }: ReportFilters) =>
  Object.values(rest).some((v) => v !== undefined);

interface Sum {
  type: LedgerType;
  debit: LedgerAccount;
  credit: LedgerAccount;
  category: string | null;
  amount: number;
}

/**
 * Income and costs for a period, from the ledger. When filtered to some orders, costs that belong to no
 * single order (rider trips, payout charges, running costs) are left out, because sharing them would be a guess.
 */
export async function profitabilityOf(f: ReportFilters, { from, to }: Range): Promise<Profitability> {
  const orders = await orderFilter(f);
  const done = { ...orders, status: f.status ?? 'delivered', deliveredAt: { $gte: from, $lt: to } };
  const only = narrowed(f);
  const [[goods], sums] = await Promise.all([
    Order.totals<{ gmv: number; count: number }>(
      { gmv: addUp(t.orders.subtotal), count: sql`count(*)` },
      done,
    ),
    rows<Sum>(sql`
      select ${l.type} as type, ${l.debit} as debit, ${l.credit} as credit, ${l.meta} ->> 'category' as category,
        sum(${l.amount}) as amount
      from ${l} ${only ? sql`join ${t.orders} on ${t.orders.id} = ${l.orderId} and ${Order.where(orders)}` : sql``}
      where ${LedgerEntry.where({ simulated: false, at: { $gte: from, $lt: to } })}
      group by 1, 2, 3, 4`),
  ]);
  /** What an account gained, in its natural direction, so corrections and returned commission are included. */
  const net = (account: LedgerAccount) => {
    const debit = sums.reduce((n, s) => n + (s.debit === account ? s.amount : 0), 0);
    const credit = sums.reduce((n, s) => n + (s.credit === account ? s.amount : 0), 0);
    return ['asset', 'expense'].includes(LEDGER_ACCOUNTS[account]) ? debit - credit : credit - debit;
  };
  const byCategory = new Map<string, number>();
  for (const s of sums) {
    const sign = Number(s.debit === 'operating_expense') - Number(s.credit === 'operating_expense');
    if (sign) {
      const key = s.category ?? 'other';
      byCategory.set(key, (byCategory.get(key) ?? 0) + sign * s.amount);
    }
  }
  const commission = net('commission_revenue');
  const deliveryFees = net('delivery_revenue');
  const deliverySubsidies = net('delivery_subsidy_cost');
  // Subsidies are moved out of rider cost when booked. Riders were still paid all of it.
  const riderPayments = net('rider_cost') + deliverySubsidies;
  const deliveryMargin = deliveryFees - riderPayments;
  const serviceFees = net('service_fee_revenue');
  const advertising = net('ad_revenue');
  const subscriptions = net('subscription_revenue');
  const processing = net('payment_cost');
  const promotions = net('promotion_cost');
  const referrals = net('referral_cost');
  const loyalty = net('loyalty_cost');
  const refundLosses = net('refund_loss');
  const operatingExpenses = net('operating_expense');
  // What KIOSK chose to lose on delivery is a promotional cost, so it doesn't reduce ordinary revenue.
  const grossRevenue =
    commission + deliveryMargin + deliverySubsidies + serviceFees + advertising + subscriptions;
  const netRevenue =
    grossRevenue - deliverySubsidies - processing - promotions - referrals - loyalty - refundLosses;
  return {
    gmv: goods!.gmv,
    completedOrders: goods!.count,
    commission,
    deliveryFees,
    riderPayments,
    deliveryMargin,
    deliverySubsidies,
    serviceFees,
    advertising,
    subscriptions,
    grossRevenue,
    processing,
    promotions,
    referrals,
    loyalty,
    refundLosses,
    netRevenue,
    expenses: [...byCategory].map(([category, amount]) => ({ category, amount })),
    operatingExpenses,
    operatingProfit: netRevenue - operatingExpenses,
    refunds: sums
      .filter((s) => s.type === 'refund' && s.credit === 'refunds_payable')
      .reduce((n, s) => n + s.amount, 0),
  };
}

/** Consecutive periods covering a range, in that country's days. */
export function buckets({ from, to }: Range, unit: 'day' | 'week' | 'month'): (Range & { label: string })[] {
  const out: (Range & { label: string })[] = [];
  let start = from;
  while (start < to && out.length < 400) {
    const local = localTime(start);
    const step =
      unit === 'month'
        ? Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) - aheadBy()
        : dayStart(0, start).getTime() + (unit === 'day' ? 1 : 7) * DAY;
    const end = new Date(Math.min(step, to.getTime()));
    const last = dayOf(new Date(end.getTime() - 1));
    out.push({ from: start, to: end, label: dayOf(start) === last ? last : `${dayOf(start)} to ${last}` });
    start = end;
  }
  return out;
}

type Cell = string | number | null;
type Table = Cell[][];
const names = async (ids: string[]) =>
  new Map((await Account.find({ id: { $in: ids } }).select('name phone')).map((a) => [String(a.id), a]));
const label = (key: string) => CATEGORIES.find((c) => c.key === key)?.label ?? key;
const MAX_ROWS = 50_000;

const BUILD: Record<ReportKey, (f: ReportFilters, r: Range) => Promise<Table>> = {
  async orders(f, r) {
    const orders = await Order.find({
      ...(await orderFilter(f)),
      createdAt: { $gte: r.from, $lt: r.to },
    })
      .sort({ createdAt: 1 })
      .limit(MAX_ROWS);
    const [people, shops, riders] = await Promise.all([
      names(orders.map((o) => o.customerId)),
      Business.find({ id: { $in: orders.map((o) => o.businessId) } }).select('name'),
      Rider.find({ id: { $in: orders.flatMap((o) => o.riderId ?? []) } }).select('accountId'),
    ]);
    const riderNames = await names(riders.map((x) => x.accountId));
    return [
      [
        'Order',
        'Placed',
        'Delivered',
        'Customer',
        'Business',
        'Estate',
        'Rider',
        'Items',
        'Delivery fee',
        'Expected rider pay',
        'Expected processing',
        'Expected delivery running cost',
        'Expected delivery margin',
        'Delivery subsidy',
        'Service fee',
        'Discount',
        'Credit',
        'Total',
        'Commission %',
        'Commission',
        'Payment',
        'Paid',
        'Status',
        'Reason',
      ],
      ...orders.map((o): Cell[] => {
        const rider = riders.find((x) => o.riderId === x.id);
        return [
          o.number,
          kenyaTime(o.createdAt),
          kenyaTime(o.deliveredAt),
          people.get(String(o.customerId))?.name ?? '',
          shops.find((b) => b.id === o.businessId)?.name ?? '',
          o.address?.estate ?? 'Pickup',
          (rider && riderNames.get(String(rider.accountId))?.name) ?? '',
          o.subtotal,
          o.deliveryFee,
          o.economics?.riderPay ?? null,
          o.economics?.processing ?? null,
          o.economics?.operating ?? null,
          o.economics?.margin ?? null,
          o.subsidy ? (o.subsidy.used ?? o.subsidy.reserved) : 0,
          o.serviceFee,
          o.discount,
          o.credit,
          o.total,
          o.commissionPct,
          o.commission,
          o.paymentMethod,
          o.paymentStatus,
          o.status,
          o.failReason ?? o.closeReason ?? '',
        ];
      }),
    ];
  },
  async orders_by_estate(f, r) {
    const found = await Order.totals<{
      day: string;
      estate: string | null;
      orders: number;
      delivered: number;
      gmv: number;
      minutes: number | null;
    }>(
      {
        day: localDay(t.orders.createdAt),
        estate: sql`${t.orders['address.estate']}`,
        orders: sql`count(*)`,
        delivered: howMany(DELIVERED),
        gmv: addUp(t.orders.subtotal, DELIVERED),
        minutes: sql`extract(epoch from avg(${t.orders.deliveredAt} - ${t.orders.createdAt})) / 60`,
      },
      { ...(await orderFilter(f)), createdAt: { $gte: r.from, $lt: r.to } },
      sql`group by 1, 2 order by 1, 2`,
    );
    return [
      ['Day', 'Estate', 'Orders', 'Delivered', 'GMV', 'Average minutes to deliver'],
      ...found.map((x): Cell[] => [
        x.day,
        x.estate ?? 'Pickup',
        x.orders,
        x.delivered,
        x.gmv,
        x.minutes === null ? null : Math.round(x.minutes),
      ]),
    ];
  },
  async businesses(f, r) {
    const reached = (status: string) =>
      sql`(select min((h ->> 'at')::timestamptz) from jsonb_array_elements(${t.orders.history}) h where h ->> 'status' = ${status})`;
    const found = await Order.totals<{
      id: string;
      orders: number;
      rejected: number;
      cancelled: number;
      delivered: number;
      gmv: number;
      prep: number | null;
      rating: number | null;
    }>(
      {
        id: sql`${t.orders.businessId}`,
        orders: sql`count(*)`,
        rejected: howMany(sql`${t.orders.status} = 'rejected'`),
        cancelled: howMany(sql`${t.orders.status} = 'cancelled'`),
        delivered: howMany(DELIVERED),
        gmv: addUp(t.orders.subtotal, DELIVERED),
        prep: sql`extract(epoch from avg(${reached('ready')} - ${reached('accepted')})) / 60`,
        rating: sql`avg(${t.orders.rating})`,
      },
      { ...(await orderFilter(f)), createdAt: { $gte: r.from, $lt: r.to } },
      sql`group by 1 order by 6 desc`,
    );
    const shops = await Business.find({ id: { $in: found.map((x) => x.id) } });
    return [
      [
        'Business',
        'Category',
        'Estate',
        'Orders',
        'Accepted %',
        'Cancelled',
        'Delivered',
        'GMV',
        'Average prep minutes',
        'Average rating',
      ],
      ...found.map((x): Cell[] => {
        const b = shops.find((s) => s.id === x.id);
        return [
          b?.name ?? '',
          label(b?.category ?? ''),
          b?.estate ?? '',
          x.orders,
          Math.round((1 - x.rejected / x.orders) * 100),
          x.cancelled,
          x.delivered,
          x.gmv,
          x.prep === null ? null : Math.round(x.prep),
          x.rating === null ? null : Math.round(x.rating * 10) / 10,
        ];
      }),
    ];
  },
  async riders(f, r) {
    const dropsThat = (status: string) =>
      sql`sum(jsonb_array_length(jsonb_path_query_array(${t.jobs.drops}, '$[*] ? (@.status == $s)', jsonb_build_object('s', ${status}::text))))`;
    const riders = await Rider.find(f.riderId ? { id: f.riderId } : {});
    const [people, jobs] = await Promise.all([
      names(riders.map((x) => x.accountId)),
      Job.totals<{ id: string; delivered: number; failed: number; km: number }>(
        {
          id: sql`${t.jobs.riderId}`,
          km: sql`sum(${t.jobs.distanceKm})`,
          delivered: dropsThat('delivered'),
          failed: dropsThat('failed'),
        },
        { status: 'completed', review: false, finishedAt: { $gte: r.from, $lt: r.to } },
        sql`group by 1`,
      ),
    ]);
    return [
      ['Rider', 'Vehicle', 'Estate', 'Delivered', 'Failed', 'Km', 'On time %', 'Rating', 'Cash held'],
      ...riders.map((x): Cell[] => {
        const j = jobs.find((y) => y.id === x.id);
        return [
          people.get(String(x.accountId))?.name ?? '',
          x.vehicle,
          x.estate,
          j?.delivered ?? 0,
          j?.failed ?? 0,
          Math.round((j?.km ?? 0) * 10) / 10,
          x.drops ? Math.round((1 - x.lateDrops / x.drops) * 100) : null,
          x.rating ?? null,
          x.cashInHand,
        ];
      }),
    ];
  },
  revenue_daily: (f, r) => revenue(f, r, 'day'),
  revenue_weekly: (f, r) => revenue(f, r, 'week'),
  revenue_monthly: (f, r) => revenue(f, r, 'month'),
  async commission(f, r) {
    const found = await LedgerEntry.totals<{ id: string; charged: number; back: number }>(
      {
        id: sql`${l.businessId}`,
        charged: addUp(l.amount, sql`${l.credit} = 'commission_revenue'`),
        back: addUp(l.amount, sql`${l.debit} = 'commission_revenue'`),
      },
      {
        simulated: false,
        at: { $gte: r.from, $lt: r.to },
        businessId: f.businessId ?? { $exists: true },
        $or: [{ credit: 'commission_revenue' }, { debit: 'commission_revenue' }],
      },
      sql`group by 1 order by 2 desc`,
    );
    const shops = await Business.find({
      id: { $in: found.map((x) => x.id) },
      ...(f.category && { category: f.category }),
    });
    return [
      ['Business', 'KRA PIN', 'Category', 'Commission charged', 'Returned on refunds', 'Net commission'],
      ...found.flatMap((x): Cell[][] => {
        const b = shops.find((s) => s.id === x.id);
        return b ? [[b.name, b.kraPin, label(b.category), x.charged, x.back, x.charged - x.back]] : [];
      }),
    ];
  },
  async settlements(f, r) {
    const payouts = await Payout.find({
      payeeType: { $in: ['business', 'rider'] },
      createdAt: { $gte: r.from, $lt: r.to },
      ...((f.businessId ?? f.riderId) && { payeeId: f.businessId ?? f.riderId }),
    }).sort({ createdAt: 1 });
    const who = await payeeNames(payouts);
    return [
      [
        'Prepared',
        'Payee',
        'Type',
        'Period from',
        'Period to',
        'Gross',
        'Cash kept back',
        'Net',
        'Sent to',
        'Status',
        'Receipt',
        'Paid',
        'Prepared by',
        'Approved by',
        'Test',
      ],
      ...payouts.map((p): Cell[] => [
        kenyaTime(p.createdAt),
        who(p.payeeId),
        p.payeeType,
        kenyaTime(p.periodFrom),
        kenyaTime(p.periodTo),
        p.gross,
        p.deductions,
        p.net,
        p.destination,
        p.status,
        p.mpesaRef ?? '',
        kenyaTime(p.paidAt),
        p.preparedBy,
        p.approvedBy ?? '',
        p.simulated ? 'yes' : '',
      ]),
    ];
  },
  async rider_earnings(f, r) {
    const found = await LedgerEntry.totals<{
      id: string;
      earned: number;
      bonus: number;
      corrections: number;
    }>(
      {
        id: sql`${l.riderId}`,
        earned: addUp(l.amount, sql`${l.type} = 'rider_earning'`),
        bonus: addUp(l.amount, sql`${l.meta} ->> 'bonus' = 'true'`),
        corrections: addUp(l.amount, sql`${l.type} = 'correction'`),
      },
      {
        simulated: false,
        at: { $gte: r.from, $lt: r.to },
        riderId: f.riderId ?? { $exists: true },
        $or: [{ type: 'rider_earning' }, { type: 'correction', debit: 'rider_payable' }],
      },
      sql`group by 1 order by 2 desc`,
    );
    const riders = await Rider.find({ id: { $in: found.map((x) => x.id) } });
    const people = await names(riders.map((x) => x.accountId));
    return [
      ['Rider', 'Earned', 'Of which bonuses', 'Corrections', 'Net'],
      ...found.map((x): Cell[] => {
        const rider = riders.find((y) => y.id === x.id);
        return [
          people.get(String(rider?.accountId))?.name ?? '',
          x.earned,
          x.bonus,
          -x.corrections,
          x.earned - x.corrections,
        ];
      }),
    ];
  },
  async mpesa(_f, r) {
    const payments = await Payment.find({ createdAt: { $gte: r.from, $lt: r.to } })
      .sort({ createdAt: 1 })
      .limit(MAX_ROWS);
    const [orders, sent] = await Promise.all([
      Order.find({ id: { $in: payments.flatMap((p) => p.orderId ?? []) } }).select('number'),
      Payout.find({ paidAt: { $gte: r.from, $lt: r.to } }).sort({ paidAt: 1 }),
    ]);
    const who = await payeeNames(sent);
    return [
      ['Time', 'Direction', 'Receipt', 'Phone or payee', 'Amount', 'For', 'Status', 'Confirmed', 'Test'],
      ...payments.map((p): Cell[] => [
        kenyaTime(p.createdAt),
        'in',
        p.mpesaReceipt ?? '',
        maskPhone(p.phone),
        p.amount,
        orders.find((o) => p.orderId === o.id)?.number ?? (p.riderId ? 'Rider cash' : 'Unmatched'),
        p.returned ? 'returned' : p.status,
        kenyaTime(p.verifiedAt),
        p.simulated ? 'yes' : '',
      ]),
      ...sent.map((p): Cell[] => [
        kenyaTime(p.paidAt),
        'out',
        p.mpesaRef ?? '',
        who(p.payeeId) || p.destination,
        p.net,
        p.payeeType === 'customer' ? 'Refund' : 'Payout',
        p.status,
        kenyaTime(p.paidAt),
        p.simulated ? 'yes' : '',
      ]),
    ];
  },
  async refunds(f, r) {
    const refunds = await Refund.find({ createdAt: { $gte: r.from, $lt: r.to } }).sort({ createdAt: 1 });
    const orders = await Order.find({
      id: { $in: refunds.map((x) => x.orderId) },
      ...(await orderFilter(f)),
    });
    const shops = await Business.find({ id: { $in: orders.map((o) => o.businessId) } }).select('name');
    return [
      [
        'Asked',
        'Order',
        'Business',
        'Reason',
        'Kind',
        'Amount',
        'Paid for by',
        'Business share',
        'Commission returned',
        'Business said',
        'Status',
      ],
      ...refunds.flatMap((x): Cell[][] => {
        const o = orders.find((y) => y.id === x.orderId);
        return o
          ? [
              [
                kenyaTime(x.createdAt),
                o.number,
                shops.find((b) => b.id === o.businessId)?.name ?? '',
                x.reason,
                x.kind,
                x.amount,
                x.borneBy ?? '',
                x.businessPart,
                x.commissionBack,
                x.businessView ?? '',
                x.status,
              ],
            ]
          : [];
      }),
    ];
  },
  async promotions(f, r) {
    const found = await rows<{
      promotion: string;
      funder: string;
      uses: number;
      amount: number;
      sales: number;
    }>(sql`
      select p ->> 'promotionId' as promotion, p ->> 'funder' as funder, count(*) as uses,
        sum((p ->> 'amount')::bigint) as amount, sum(${t.orders.subtotal}) as sales
      from ${t.orders}, jsonb_array_elements(${t.orders.promotions}) p
      where ${Order.where({
        ...(await orderFilter(f)),
        status: 'delivered',
        deliveredAt: { $gte: r.from, $lt: r.to },
      })}
      group by 1, 2 order by 4 desc`);
    const promos = await Promotion.find({ id: { $in: found.map((x) => x.promotion) } });
    return [
      ['Offer', 'Code', 'Paid for by', 'Delivered orders', 'Given away', 'Sales on those orders'],
      ...found.map((x): Cell[] => {
        const p = promos.find((y) => y.id === x.promotion);
        return [
          p?.name ?? 'Free delivery',
          p?.code ?? '',
          x.funder === 'kiosk' ? 'KIOSK' : 'Business',
          x.uses,
          x.amount,
          x.sales,
        ];
      }),
    ];
  },
  async referrals(_f, r) {
    const referrals = await Referral.find({ createdAt: { $gte: r.from, $lt: r.to } }).sort({ createdAt: 1 });
    const [people, paid] = await Promise.all([
      names(referrals.flatMap((x) => [x.referrerId, x.friendId])),
      LedgerEntry.find({
        type: 'referral_reward',
        orderId: { $in: referrals.flatMap((x) => x.orderId ?? []) },
      }),
    ]);
    return [
      ['Invited', 'By', 'Friend', 'Status', 'Reason', 'Rewarded', 'Cost'],
      ...referrals.map((x): Cell[] => [
        kenyaTime(x.createdAt),
        people.get(String(x.referrerId))?.name ?? '',
        people.get(String(x.friendId))?.name ?? '',
        x.status,
        x.reason ?? '',
        kenyaTime(x.rewardedAt),
        paid.filter((p) => x.orderId && p.orderId === x.orderId).reduce((n, p) => n + p.amount, 0),
      ]),
    ];
  },
  async expenses(_f, r) {
    const rows = await LedgerEntry.find({
      simulated: { $ne: true },
      at: { $gte: r.from, $lt: r.to },
      $or: [
        { debit: { $in: ['operating_expense', 'payment_cost'] } },
        { credit: { $in: ['operating_expense', 'payment_cost'] } },
      ],
    }).sort({ at: 1 });
    return [
      ['Date', 'Category', 'Reference', 'Paid from', 'Amount', 'Recorded by'],
      ...rows.map((x): Cell[] => {
        const cost = ['operating_expense', 'payment_cost'].includes(x.debit);
        return [
          kenyaTime(x.at),
          x.type === 'processing_fee'
            ? 'M-Pesa charges'
            : ((x.meta as { category?: string } | undefined)?.category ?? 'correction'),
          x.reference,
          cost ? x.credit : x.debit,
          cost ? x.amount : -x.amount,
          x.actor,
        ];
      }),
    ];
  },
  async ledger(f, r) {
    const rows = await LedgerEntry.find({
      at: { $gte: r.from, $lt: r.to },
      ...(f.businessId && { businessId: f.businessId }),
      ...(f.riderId && { riderId: f.riderId }),
      ...(f.customerId && { accountId: f.customerId }),
    })
      .sort({ at: 1, id: 1 })
      .limit(MAX_ROWS);
    return [
      [
        'Transaction',
        'Time',
        'Type',
        'Debit',
        'Credit',
        'Amount',
        'Currency',
        'Reference',
        'Order',
        'Actor',
        'Status',
        'Reverses',
        'Test',
      ],
      ...rows.map((x): Cell[] => [
        String(x.id),
        kenyaTime(x.at),
        x.type,
        x.debit,
        x.credit,
        x.amount,
        x.currency,
        x.reference,
        x.orderId ? String(x.orderId) : '',
        x.actor,
        x.status,
        x.reverses ? String(x.reverses) : '',
        x.simulated ? 'yes' : '',
      ]),
    ];
  },
  /** Everyone still waiting for a first order, however long ago they joined: the oldest need a call most. */
  async never_ordered() {
    const people = await Account.find(NEVER_ORDERED).sort({ createdAt: 1 }).limit(MAX_ROWS);
    const last = await lastContacts(people.map((p) => p.id));
    return [
      ['Account', 'Name', 'Phone', 'Joined', 'Days since', 'Last contact', 'How it went'],
      ...people.map((p): Cell[] => {
        const c = last.get(p.id);
        return [
          p.id,
          p.name,
          maskPhone(p.phone),
          kenyaTime(p.createdAt),
          Math.floor((Date.now() - p.createdAt.getTime()) / DAY),
          kenyaTime(c?.at),
          c?.outcome.replaceAll('_', ' ') ?? '',
        ];
      }),
    ];
  },
  async audit(f, r) {
    const rows = await AuditLog.find({
      at: { $gte: r.from, $lt: r.to },
      ...(f.about && { subjectId: f.about }),
      ...(f.actor && { actor: f.actor }),
      ...(f.outcome && { outcome: f.outcome }),
      ...(f.words && {
        $or: [{ action: like(f.words) }, { target: like(f.words) }, { reason: like(f.words) }],
      }),
    })
      .sort({ at: 1 })
      .limit(MAX_ROWS);
    return [
      [
        'Time',
        'Staff member',
        'Role',
        'Action',
        'Target',
        'Reason',
        'Result',
        'Address',
        'Browser',
        'Approval',
      ],
      ...rows.map((x): Cell[] => [
        kenyaTime(x.at),
        x.actor,
        x.actorRole ?? '',
        x.action,
        x.target,
        x.reason ?? '',
        x.outcome,
        x.ip ?? '',
        x.agent ? deviceName(x.agent) : '',
        x.approvalId ?? '',
      ]),
    ];
  },
  /** Everyone, whatever dates are asked for: it is a list and not a history. */
  async administrators() {
    const [people, named] = await Promise.all([AdminUser.find().sort({ name: 1 }), roleNames()]);
    const name = (id: string | null | undefined) => people.find((p) => p.id === id)?.name ?? '';
    return [
      ['Name', 'Email', 'Phone', 'Role', 'Status', 'Last sign-in', 'Created', 'Invited by'],
      ...people.map((p): Cell[] => [
        p.name,
        p.email,
        p.phone ?? '',
        named(p.role),
        p.status,
        p.lastSignInAt ? kenyaTime(p.lastSignInAt) : 'Never',
        kenyaTime(p.createdAt),
        name(p.invitedBy),
      ]),
    ];
  },
  async admin_sign_ins(_f, r) {
    const rows = await AdminSignIn.find({ at: { $gte: r.from, $lt: r.to } })
      .sort({ at: 1 })
      .limit(MAX_ROWS);
    return [
      ['Time', 'Email', 'Result', 'Reason', 'Stands out', 'Address', 'Browser'],
      ...rows.map((x): Cell[] => [
        kenyaTime(x.at),
        x.email,
        x.ok ? 'Signed in' : 'Refused',
        x.reason ?? '',
        x.odd ?? '',
        x.ip ?? '',
        x.agent ? deviceName(x.agent) : '',
      ]),
    ];
  },
};

async function revenue(f: ReportFilters, r: Range, unit: 'day' | 'week' | 'month'): Promise<Table> {
  const rows: Table = [];
  for (const b of buckets(r, unit)) {
    const p = await profitabilityOf(f, b);
    rows.push([
      b.label,
      p.completedOrders,
      p.gmv,
      p.commission,
      p.deliveryFees,
      p.riderPayments,
      p.deliveryMargin,
      p.deliverySubsidies,
      p.serviceFees,
      p.advertising,
      p.subscriptions,
      p.grossRevenue,
      p.processing,
      p.promotions + p.referrals + p.loyalty,
      p.refundLosses,
      p.netRevenue,
      p.operatingExpenses,
      p.operatingProfit,
    ]);
  }
  return [
    [
      'Period',
      'Orders',
      'GMV',
      'Commission',
      'Delivery fees',
      'Rider pay',
      'Delivery margin',
      'Delivery subsidies',
      'Service fees',
      'Advertising',
      'Subscriptions',
      'Gross revenue',
      'M-Pesa charges',
      'Promotions and rewards',
      'Refund losses',
      'Net revenue',
      'Running costs',
      'Operating profit (estimate)',
    ],
    ...rows,
  ];
}

/** Names for a list of payouts, whoever they went to. */
export async function payeeNames(payouts: { payeeType: string; payeeId: string }[]) {
  const ids = (type: string) => payouts.filter((p) => p.payeeType === type).map((p) => p.payeeId);
  const [shops, riders] = await Promise.all([
    Business.find({ id: { $in: ids('business') } }).select('name'),
    Rider.find({ id: { $in: ids('rider') } }).select('accountId'),
  ]);
  const people = await names([...riders.map((r) => r.accountId), ...ids('customer')]);
  return (payeeId: string): string => {
    const rider = riders.find((r) => r.id === payeeId);
    return (
      shops.find((b) => b.id === payeeId)?.name ?? people.get(String(rider?.accountId ?? payeeId))?.name ?? ''
    );
  };
}

export const buildReport = (key: ReportKey, f: ReportFilters) => BUILD[key](f, rangeOf(f));

export async function reportFileOf(key: ReportKey, f: ReportFilters, format: 'csv' | 'xlsx') {
  const table = await buildReport(key, f);
  const { from, to } = rangeOf(f);
  const filename = `kiosk-${key.replaceAll('_', '-')}-${dayOf(from)}-to-${dayOf(to)}.${format}`;
  if (format === 'csv')
    // The mark at the start makes Excel read names correctly.
    return {
      filename,
      contentType: 'text/csv; charset=utf-8',
      base64: Buffer.from(`\uFEFF${toCsv(table)}`).toString('base64'),
    };
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  const sheet = book.addWorksheet(REPORTS[key].label.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.addRows(table);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((c, i) => {
    c.width = Math.min(
      40,
      Math.max(12, ...table.slice(0, 200).map((row) => String(row[i] ?? '').length + 2)),
    );
    if (typeof table[1]?.[i] === 'number' && !String(table[0]![i]).includes('%')) c.numFmt = '#,##0.##';
  });
  return {
    filename,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    base64: Buffer.from(await book.xlsx.writeBuffer()).toString('base64'),
  };
}
