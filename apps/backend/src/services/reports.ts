import { aheadBy, localTime, zoneOffset } from '@kiosk/utilities';
import { CATEGORIES } from '@kiosk/shared-types';
import { REPORTS, type Profitability, type ReportFilters, type ReportKey } from '@kiosk/validation';
import { Types } from 'mongoose';
import { AuditLog } from '../models/admin';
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
import { dayStart, toCsv } from './finance';

const DAY = 86_400_000;
const id = (value: string) => new Types.ObjectId(value);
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
async function orderFilter(f: ReportFilters) {
  const businesses = f.category && (await Business.find({ category: f.category }).distinct('_id'));
  return {
    review: { $ne: true },
    ...(f.businessId && { businessId: id(f.businessId) }),
    ...(businesses && !f.businessId && { businessId: { $in: businesses } }),
    ...(f.businessId && businesses && { $expr: { $in: ['$businessId', businesses] } }),
    ...(f.riderId && { riderId: id(f.riderId) }),
    ...(f.customerId && { customerId: id(f.customerId) }),
    ...(f.estate && { 'address.estate': f.estate }),
    ...(f.paymentMethod && { paymentMethod: f.paymentMethod }),
    ...(f.status && { status: f.status }),
  };
}
const narrowed = ({ from: _from, to: _to, ...rest }: ReportFilters) =>
  Object.values(rest).some((v) => v !== undefined);

interface Sum {
  _id: { type: LedgerType; debit: LedgerAccount; credit: LedgerAccount; category: string | null };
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
    Order.aggregate<{ gmv: number; count: number }>([
      { $match: done },
      { $group: { _id: null, gmv: { $sum: '$subtotal' }, count: { $sum: 1 } } },
    ]),
    LedgerEntry.aggregate<Sum>([
      { $match: { simulated: { $ne: true }, at: { $gte: from, $lt: to } } },
      ...(only
        ? [
            { $lookup: { from: 'orders', localField: 'orderId', foreignField: '_id', as: 'order' } },
            { $match: { order: { $elemMatch: orders } } },
          ]
        : []),
      {
        $group: {
          _id: { type: '$type', debit: '$debit', credit: '$credit', category: '$meta.category' },
          amount: { $sum: '$amount' },
        },
      },
    ]),
  ]);
  /** What an account gained, in its natural direction, so corrections and returned commission are included. */
  const net = (account: LedgerAccount) => {
    const debit = sums.reduce((n, s) => n + (s._id.debit === account ? s.amount : 0), 0);
    const credit = sums.reduce((n, s) => n + (s._id.credit === account ? s.amount : 0), 0);
    return ['asset', 'expense'].includes(LEDGER_ACCOUNTS[account]) ? debit - credit : credit - debit;
  };
  const byCategory = new Map<string, number>();
  for (const s of sums) {
    const sign = Number(s._id.debit === 'operating_expense') - Number(s._id.credit === 'operating_expense');
    if (sign) {
      const key = s._id.category ?? 'other';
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
    gmv: goods?.gmv ?? 0,
    completedOrders: goods?.count ?? 0,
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
      .filter((s) => s._id.type === 'refund' && s._id.credit === 'refunds_payable')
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
const names = async (ids: Types.ObjectId[]) =>
  new Map((await Account.find({ _id: { $in: ids } }).select('name phone')).map((a) => [String(a._id), a]));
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
      Business.find({ _id: { $in: orders.map((o) => o.businessId) } }).select('name'),
      Rider.find({ _id: { $in: orders.flatMap((o) => o.riderId ?? []) } }).select('accountId'),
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
        const rider = riders.find((x) => o.riderId?.equals(x._id));
        return [
          o.number,
          kenyaTime(o.createdAt),
          kenyaTime(o.deliveredAt),
          people.get(String(o.customerId))?.name ?? '',
          shops.find((b) => b._id.equals(o.businessId))?.name ?? '',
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
    const rows = await Order.aggregate<{
      _id: { day: string; estate: string | null };
      orders: number;
      delivered: number;
      gmv: number;
      minutes: number | null;
    }>([
      { $match: { ...(await orderFilter(f)), createdAt: { $gte: r.from, $lt: r.to } } },
      {
        $group: {
          _id: {
            day: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: zoneOffset() } },
            estate: '$address.estate',
          },
          orders: { $sum: 1 },
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
          gmv: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$subtotal', 0] } },
          minutes: { $avg: { $divide: [{ $subtract: ['$deliveredAt', '$createdAt'] }, 60_000] } },
        },
      },
      { $sort: { '_id.day': 1, '_id.estate': 1 } },
    ]);
    return [
      ['Day', 'Estate', 'Orders', 'Delivered', 'GMV', 'Average minutes to deliver'],
      ...rows.map((x): Cell[] => [
        x._id.day,
        x._id.estate ?? 'Pickup',
        x.orders,
        x.delivered,
        x.gmv,
        x.minutes === null ? null : Math.round(x.minutes),
      ]),
    ];
  },
  async businesses(f, r) {
    const rows = await Order.aggregate<{
      _id: Types.ObjectId;
      orders: number;
      rejected: number;
      cancelled: number;
      delivered: number;
      gmv: number;
      prep: number | null;
      rating: number | null;
    }>([
      { $match: { ...(await orderFilter(f)), createdAt: { $gte: r.from, $lt: r.to } } },
      {
        $addFields: Object.fromEntries(
          (['accepted', 'ready'] as const).map((s) => [
            s,
            {
              $first: {
                $map: {
                  input: { $filter: { input: '$history', cond: { $eq: ['$$this.status', s] } } },
                  in: '$$this.at',
                },
              },
            },
          ]),
        ),
      },
      {
        $group: {
          _id: '$businessId',
          orders: { $sum: 1 },
          rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
          gmv: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$subtotal', 0] } },
          prep: { $avg: { $divide: [{ $subtract: ['$ready', '$accepted'] }, 60_000] } },
          rating: { $avg: '$rating' },
        },
      },
      { $sort: { gmv: -1 } },
    ]);
    const shops = await Business.find({ _id: { $in: rows.map((x) => x._id) } });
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
      ...rows.map((x): Cell[] => {
        const b = shops.find((s) => s._id.equals(x._id));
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
    const riders = await Rider.find(f.riderId ? { _id: f.riderId } : {});
    const [people, jobs] = await Promise.all([
      names(riders.map((x) => x.accountId)),
      Job.aggregate<{ _id: Types.ObjectId; delivered: number; failed: number; km: number }>([
        { $match: { status: 'completed', review: { $ne: true }, finishedAt: { $gte: r.from, $lt: r.to } } },
        {
          $group: {
            _id: '$riderId',
            km: { $sum: '$distanceKm' },
            ...Object.fromEntries(
              (['delivered', 'failed'] as const).map((s) => [
                s,
                { $sum: { $size: { $filter: { input: '$drops', cond: { $eq: ['$$this.status', s] } } } } },
              ]),
            ),
          },
        },
      ]),
    ]);
    return [
      ['Rider', 'Vehicle', 'Estate', 'Delivered', 'Failed', 'Km', 'On time %', 'Rating', 'Cash held'],
      ...riders.map((x): Cell[] => {
        const j = jobs.find((y) => y._id.equals(x._id));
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
    const rows = await LedgerEntry.aggregate<{ _id: Types.ObjectId; charged: number; back: number }>([
      {
        $match: {
          simulated: { $ne: true },
          at: { $gte: r.from, $lt: r.to },
          businessId: f.businessId ? id(f.businessId) : { $exists: true },
          $or: [{ credit: 'commission_revenue' }, { debit: 'commission_revenue' }],
        },
      },
      {
        $group: {
          _id: '$businessId',
          charged: { $sum: { $cond: [{ $eq: ['$credit', 'commission_revenue'] }, '$amount', 0] } },
          back: { $sum: { $cond: [{ $eq: ['$debit', 'commission_revenue'] }, '$amount', 0] } },
        },
      },
      { $sort: { charged: -1 } },
    ]);
    const shops = await Business.find({
      _id: { $in: rows.map((x) => x._id) },
      ...(f.category && { category: f.category }),
    });
    return [
      ['Business', 'KRA PIN', 'Category', 'Commission charged', 'Returned on refunds', 'Net commission'],
      ...rows.flatMap((x): Cell[][] => {
        const b = shops.find((s) => s._id.equals(x._id));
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
    const rows = await LedgerEntry.aggregate<{
      _id: Types.ObjectId;
      earned: number;
      bonus: number;
      corrections: number;
    }>([
      {
        $match: {
          simulated: { $ne: true },
          at: { $gte: r.from, $lt: r.to },
          riderId: f.riderId ? id(f.riderId) : { $exists: true },
          $or: [{ type: 'rider_earning' }, { type: 'correction', debit: 'rider_payable' }],
        },
      },
      {
        $group: {
          _id: '$riderId',
          earned: { $sum: { $cond: [{ $eq: ['$type', 'rider_earning'] }, '$amount', 0] } },
          bonus: { $sum: { $cond: [{ $eq: ['$meta.bonus', true] }, '$amount', 0] } },
          corrections: { $sum: { $cond: [{ $eq: ['$type', 'correction'] }, '$amount', 0] } },
        },
      },
      { $sort: { earned: -1 } },
    ]);
    const riders = await Rider.find({ _id: { $in: rows.map((x) => x._id) } });
    const people = await names(riders.map((x) => x.accountId));
    return [
      ['Rider', 'Earned', 'Of which bonuses', 'Corrections', 'Net'],
      ...rows.map((x): Cell[] => {
        const rider = riders.find((y) => y._id.equals(x._id));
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
      Order.find({ _id: { $in: payments.flatMap((p) => p.orderId ?? []) } }).select('number'),
      Payout.find({ paidAt: { $gte: r.from, $lt: r.to } }).sort({ paidAt: 1 }),
    ]);
    const who = await payeeNames(sent);
    return [
      ['Time', 'Direction', 'Receipt', 'Phone or payee', 'Amount', 'For', 'Status', 'Confirmed', 'Test'],
      ...payments.map((p): Cell[] => [
        kenyaTime(p.createdAt),
        'in',
        p.mpesaReceipt ?? '',
        p.phone ?? '',
        p.amount,
        orders.find((o) => p.orderId?.equals(o._id))?.number ?? (p.riderId ? 'Rider cash' : 'Unmatched'),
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
      _id: { $in: refunds.map((x) => x.orderId) },
      ...(await orderFilter(f)),
    });
    const shops = await Business.find({ _id: { $in: orders.map((o) => o.businessId) } }).select('name');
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
        const o = orders.find((y) => y._id.equals(x.orderId));
        return o
          ? [
              [
                kenyaTime(x.createdAt),
                o.number,
                shops.find((b) => b._id.equals(o.businessId))?.name ?? '',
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
    const rows = await Order.aggregate<{
      _id: { promotion: Types.ObjectId; funder: string };
      uses: number;
      amount: number;
      sales: number;
    }>([
      {
        $match: {
          ...(await orderFilter(f)),
          status: 'delivered',
          deliveredAt: { $gte: r.from, $lt: r.to },
        },
      },
      { $unwind: '$promotions' },
      {
        $group: {
          _id: { promotion: '$promotions.promotionId', funder: '$promotions.funder' },
          uses: { $sum: 1 },
          amount: { $sum: '$promotions.amount' },
          sales: { $sum: '$subtotal' },
        },
      },
      { $sort: { amount: -1 } },
    ]);
    const promos = await Promotion.find({ _id: { $in: rows.map((x) => x._id.promotion) } });
    return [
      ['Offer', 'Code', 'Paid for by', 'Delivered orders', 'Given away', 'Sales on those orders'],
      ...rows.map((x): Cell[] => {
        const p = promos.find((y) => y._id.equals(x._id.promotion));
        return [
          p?.name ?? 'Free delivery',
          p?.code ?? '',
          x._id.funder === 'kiosk' ? 'KIOSK' : 'Business',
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
        paid.filter((p) => x.orderId && p.orderId?.equals(x.orderId)).reduce((n, p) => n + p.amount, 0),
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
      .sort({ at: 1, _id: 1 })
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
        String(x._id),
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
  async audit(_f, r) {
    const rows = await AuditLog.find({ at: { $gte: r.from, $lt: r.to } })
      .sort({ at: 1 })
      .limit(MAX_ROWS);
    return [
      ['Time', 'Staff member', 'Role', 'Action', 'Target', 'Result', 'Address'],
      ...rows.map((x): Cell[] => [
        kenyaTime(x.at),
        x.actor,
        x.actorRole ?? '',
        x.action,
        x.target,
        x.outcome,
        x.ip ?? '',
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
export async function payeeNames(payouts: { payeeType: string; payeeId: Types.ObjectId }[]) {
  const ids = (type: string) => payouts.filter((p) => p.payeeType === type).map((p) => p.payeeId);
  const [shops, riders] = await Promise.all([
    Business.find({ _id: { $in: ids('business') } }).select('name'),
    Rider.find({ _id: { $in: ids('rider') } }).select('accountId'),
  ]);
  const people = await names([...riders.map((r) => r.accountId), ...ids('customer')]);
  return (payeeId: Types.ObjectId): string => {
    const rider = riders.find((r) => r._id.equals(payeeId));
    return (
      shops.find((b) => b._id.equals(payeeId))?.name ??
      people.get(String(rider?.accountId ?? payeeId))?.name ??
      ''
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
