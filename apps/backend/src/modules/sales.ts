import { sql } from 'drizzle-orm';
import { addUp } from '../database/model';
import { localTime } from '@kiosk/utilities';
import {
  AD_PLACEMENTS,
  businessFinance,
  businessRefunds,
  businessTransactions,
  campaignBody,
  growResponse,
  objectId,
  payoutOrders,
  payoutsResponse,
  periodQuery,
  planBody,
  PLANS,
  rangeQuery,
  refundViewBody,
} from '@kiosk/validation';
import { z } from 'zod';
import { transaction } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, staffOf } from '../middleware/auth';
import { Campaign, PAID_FROM, Payout, Subscription } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Product } from '../models/marketplace';
import { Payment, Refund } from '../models/payments';
import { commissionFor, configAt } from '../services/config';
import {
  businessStatement,
  daily,
  dayStart,
  periodStart,
  REAL,
  sumOf,
  toCsv,
  toPayout,
} from '../services/finance';
import { choosePlan, stopCampaign } from '../services/growth';
import { balance } from '../services/ledger';
import { split } from '../services/settle';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ordersIn = (businessId: string, from: Date, to: Date) =>
  Order.find({ businessId, status: 'delivered', review: false, deliveredAt: { $gt: from, $lte: to } }).sort({
    deliveredAt: 1,
  });

/** What the business earned and how each payout was worked out. Nothing here can change an amount. */
export function salesRoutes(api: Api, deps: Deps): void {
  const { requireStaff } = guards(deps);
  const common = { tag: 'Business money', security: 'session', use: requireStaff('sales') } as const;
  const id = z.object({ id: objectId });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/finance',
    summary: 'Sales, commission and what you keep',
    query: periodQuery,
    response: businessFinance,
    handler: async ({ query }, req) => {
      const { businessId } = staffOf(req);
      const business = await Business.findById(businessId).orFail();
      const days = query.period === 'month' ? 30 : 7;
      const [statement, chart, owed, onItsWay, paidOut, rules, rate] = await Promise.all([
        businessStatement(businessId, periodStart(query.period)),
        daily(
          { businessId, type: 'sale' },
          days,
          addUp(
            sql`amount - coalesce((meta ->> 'ownDelivery')::bigint, 0) + coalesce((meta ->> 'businessDiscount')::bigint, 0)`,
          ),
        ),
        balance('business_payable', { businessId, ...REAL }),
        balance('payouts_in_transit', { businessId, ...REAL }),
        sumOf({ businessId, type: 'payout', credit: { $in: PAID_FROM } }),
        configAt('settlements'),
        commissionFor(business),
      ]);
      return {
        period: query.period,
        statement,
        commissionPct: rate.pct,
        chart,
        owed,
        onItsWay,
        paidOut,
        nextPayout: {
          day: DAYS[rules.businessDay]!,
          time: rules.businessTime,
          minimum: rules.minimumPayout,
        },
        destination: `${business.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${business.till}`,
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/finance/statement',
    summary: 'A statement to download, one row per order',
    query: rangeQuery,
    response: z.object({ filename: z.string(), csv: z.string() }),
    handler: async ({ query }, req) => {
      const { businessId } = staffOf(req);
      const from = query.from ? new Date(query.from) : dayStart(29);
      const to = query.to ? new Date(query.to) : new Date();
      if (to.getTime() - from.getTime() > 366 * 86_400_000)
        throw new ApiError(400, 'TOO_LONG', 'Choose a year or less.');
      const [orders, s] = await Promise.all([
        ordersIn(businessId, from, to),
        businessStatement(businessId, from, to),
      ]);
      const csv = toCsv([
        [
          'Order',
          'Delivered',
          'Payment',
          'Sales',
          'Your discount',
          'Commission %',
          'Commission',
          'Delivery you keep',
          'Net',
        ],
        ...orders.map((o) => {
          const m = split(o);
          return [
            o.number,
            o.deliveredAt!.toISOString(),
            o.paymentMethod,
            m.productSales,
            m.businessDiscount,
            o.commissionPct,
            m.commission,
            m.ownDelivery,
            m.businessNet,
          ];
        }),
        [],
        ['Product sales', s.productSales],
        ['Your discounts', -s.discounts],
        ['KIOSK commission', -s.commission],
        ['Delivery you keep', s.deliveryKept],
        ['Refunds', -s.refunds],
        ['Commission returned on refunds', s.commissionReturned],
        ['Cash your staff collected', -s.cashKept],
        ['Advertising and plans', -s.charges],
        ['Corrections', s.corrections],
        ['Net earnings', s.net],
      ]);
      const day = (d: Date) => localTime(d).toISOString().slice(0, 10);
      return { filename: `kiosk-statement-${day(from)}-to-${day(to)}.csv`, csv };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/settlements',
    summary: 'Payouts, newest first',
    response: payoutsResponse,
    handler: async (_input, req) => ({
      payouts: (
        await Payout.find({ payeeType: 'business', payeeId: staffOf(req).businessId })
          .sort({ createdAt: -1 })
          .limit(50)
      ).map(toPayout),
    }),
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/settlements/:id',
    summary: 'How one payout was worked out, order by order',
    params: id,
    response: payoutOrders,
    handler: async ({ params }, req) => {
      const { businessId } = staffOf(req);
      const payout = await Payout.findOne({ id: params.id, payeeType: 'business', payeeId: businessId });
      if (!payout) throw notFound('Payout not found.');
      const from = payout.periodFrom ?? new Date(0);
      const [statement, orders] = await Promise.all([
        businessStatement(businessId, from, payout.periodTo),
        ordersIn(businessId, from, payout.periodTo).limit(500),
      ]);
      return {
        payout: toPayout(payout),
        statement,
        orders: orders.map((o) => {
          const m = split(o);
          return {
            id: String(o.id),
            number: o.number,
            at: o.deliveredAt!.toISOString(),
            sales: m.productSales,
            discount: m.businessDiscount,
            commissionPct: o.commissionPct,
            commission: m.commission,
            delivery: m.ownDelivery,
            net: m.businessNet,
          };
        }),
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/transactions',
    summary: 'Payments for this shop’s orders',
    response: businessTransactions,
    handler: async (_input, req) => {
      const orders = await Order.find({
        businessId: staffOf(req).businessId,
        paymentStatus: { $in: ['paid', 'refunded'] },
      })
        .sort({ createdAt: -1 })
        .limit(100);
      const [payments, customers] = await Promise.all([
        Payment.find({ orderId: { $in: orders.map((o) => o.id) }, status: 'confirmed' }),
        Account.find({ id: { $in: orders.map((o) => o.customerId) } }).select('name'),
      ]);
      return {
        transactions: orders.map((o) => {
          const payment = payments.find((p) => p.orderId === o.id);
          return {
            id: String(o.id),
            receipt: payment?.mpesaReceipt ?? null,
            customer: customers.find((c) => c.id === o.customerId)?.name || 'Customer',
            order: o.number,
            amount: o.total,
            method: o.paymentMethod,
            at: (payment?.verifiedAt ?? o.deliveredAt ?? o.createdAt).toISOString(),
            status: o.paymentStatus,
          };
        }),
      };
    },
  });

  const refunds = async (businessId: string) => {
    const orders = await Order.find({ businessId, refundRequests: { $gt: 0 } }).select('number customerId');
    const [list, customers] = await Promise.all([
      Refund.find({ orderId: { $in: orders.map((o) => o.id) }, kind: 'complaint' })
        .sort({ createdAt: -1 })
        .limit(100),
      Account.find({ id: { $in: orders.map((o) => o.customerId) } }).select('name'),
    ]);
    return {
      refunds: list.map((r) => {
        const order = orders.find((o) => o.id === r.orderId)!;
        return {
          id: String(r.id),
          orderId: String(order.id),
          order: order.number,
          customer: customers.find((c) => c.id === order.customerId)?.name || 'Customer',
          amount: r.amount,
          reason: r.reason,
          status: r.status,
          view: r.businessView ?? null,
          yourPart: r.businessPart - r.commissionBack,
          at: r.createdAt.toISOString(),
        };
      }),
    };
  };
  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/refunds',
    summary: 'Refunds customers have asked for',
    response: businessRefunds,
    handler: async (_input, req) => refunds(staffOf(req).businessId),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/refunds/:id',
    summary: 'Say whether you agree. KIOSK decides.',
    params: id,
    body: refundViewBody,
    response: businessRefunds,
    handler: async ({ params, body }, req) => {
      const { businessId } = staffOf(req);
      const refund = await Refund.findOne({ id: params.id, status: 'requested', kind: 'complaint' });
      if (!refund || !(await Order.exists({ id: refund.orderId, businessId })))
        throw notFound('Refund not found.');
      await Refund.updateOne({ id: refund.id, status: 'requested' }, { $set: { businessView: body.view } });
      return refunds(businessId);
    },
  });

  // ---- Advertising and plans. Both are off at launch. ----

  const grow = async (businessId: string) => {
    const [ads, plans, campaigns, current] = await Promise.all([
      configAt('ads'),
      configAt('subscriptions'),
      Campaign.find({ businessId }).sort({ createdAt: -1 }).limit(30),
      Subscription.findOne({ businessId }),
    ]);
    return {
      ads: {
        on: ads.on,
        perDay: Object.fromEntries(AD_PLACEMENTS.map((p) => [p, ads.perDay[p]])) as Record<
          (typeof AD_PLACEMENTS)[number],
          number
        >,
        campaigns: campaigns.map((c) => ({
          id: String(c.id),
          placement: c.placement,
          title: c.title,
          startsAt: c.startsAt.toISOString(),
          endsAt: c.endsAt.toISOString(),
          budget: c.budget,
          status: c.status,
          note: c.note ?? null,
          impressions: c.impressions,
          clicks: c.clicks,
        })),
      },
      subscriptions: {
        on: plans.on,
        current: current?.plan ?? 'free',
        renewsAt: current?.renewsAt?.toISOString() ?? null,
        plans: PLANS.map((key) => ({ key, ...plans[key] })),
      },
    };
  };
  const growRoute = {
    ...common,
    tag: 'Business growth',
    use: requireStaff('promotions'),
    response: growResponse,
  } as const;

  api.route({
    ...growRoute,
    method: 'get',
    path: '/v1/business/grow',
    summary: 'Advertising and plans, and whether they are switched on',
    handler: async (_input, req) => grow(staffOf(req).businessId),
  });
  api.route({
    ...growRoute,
    method: 'post',
    path: '/v1/business/campaigns',
    summary: 'Ask to advertise. KIOSK approves it, then it is paid from your balance.',
    status: 201,
    body: campaignBody,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const ads = await configAt('ads');
      if (!ads.on) throw new ApiError(409, 'ADS_OFF', 'Advertising isn’t open yet.');
      if (body.placement === 'featured_product' && !body.productId)
        throw new ApiError(400, 'PICK_PRODUCT', 'Choose the product to feature.');
      if (body.productId && !(await Product.exists({ id: body.productId, businessId })))
        throw notFound('Product not found.');
      const startsAt = new Date(body.startsAt);
      if (startsAt.getTime() < Date.now() - 60_000)
        throw new ApiError(400, 'IN_THE_PAST', 'Choose a start from now on.');
      const budget = ads.perDay[body.placement] * body.days;
      if (budget < 1) throw new ApiError(409, 'NO_PRICE', 'This placement has no price yet.');
      await Campaign.create({
        businessId,
        placement: body.placement,
        title: body.title,
        ...(body.productId && { productId: body.productId }),
        startsAt,
        endsAt: new Date(startsAt.getTime() + body.days * 86_400_000),
        budget,
      });
      return grow(businessId);
    },
  });
  api.route({
    ...growRoute,
    method: 'post',
    path: '/v1/business/campaigns/:id/stop',
    summary: 'Stop a campaign. Unused days go back to your balance.',
    params: id,
    handler: async ({ params }, req) => {
      const { businessId } = staffOf(req);
      await transaction((session) =>
        stopCampaign({ id: params.id, businessId }, String(auth(req).account.id), session),
      );
      return grow(businessId);
    },
  });
  api.route({
    ...growRoute,
    use: requireStaff('staff'),
    method: 'post',
    path: '/v1/business/plan',
    summary: 'Change plan. Owners only.',
    body: planBody,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      await choosePlan(businessId, body.plan, String(auth(req).account.id));
      return grow(businessId);
    },
  });
}
