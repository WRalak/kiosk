import type { adminOrderRow } from '@kiosk/validation';
import { Incident } from '../models/ops';
import {
  ADMIN_ACCESS,
  hasPower,
  CATEGORIES,
  CATEGORY_KEYS,
  REQUIRED_DOCUMENTS,
  type AdminSection,
  type Category,
  type DocumentType,
} from '@kiosk/shared-types';
import { localMinutes, formatMoney, zoneOffset } from '@kiosk/utilities';
import {
  adminBusiness,
  adminBusinesses,
  adminCategories,
  adminCustomer,
  adminCustomers,
  adminLive,
  adminOrder,
  adminOrders,
  adminOverview,
  adminProducts,
  adminPromotions,
  adminRider,
  adminRiders,
  adminZones,
  businessStatusBody,
  campaignDecisionBody,
  cashReceivedBody,
  categoriesBody,
  creditBody,
  documentExpiryBody,
  documentLinkBody,
  linkResponse,
  lookupQuery,
  lookupResponse,
  newPromotionBody,
  objectId,
  okResponse,
  pageQuery,
  productActionBody,
  reasonBody,
  referralDecisionBody,
  suspendBody,
  tillBody,
  zoneBody,
} from '@kiosk/validation';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { Address, Promotion, Zone } from '../models/commerce';
import { Job } from '../models/delivery';
import { Campaign, CommissionRule, CreditMove, Payout, Referral, Subscription } from '../models/finance';
import { Account, RoleGrant, SignInEvent } from '../models/identity';
import { Business, Order, Product, ProductReport, Rider, type OrderDoc } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { commissionFor, configAt, pickRate, saveConfig } from '../services/config';
import { MARGIN_FLAGS, marginNow } from '../services/margin';
import { orderChanged } from '../services/events';
import { dayStart, REAL, sumOf } from '../services/finance';
import { decideCampaign, stopCampaign } from '../services/growth';
import { dropCancelled, takeBackJob } from '../services/jobs';
import { balance, lockPayee, post } from '../services/ledger';
import { notify } from '../services/notify';
import { closeOrder, isClosed } from '../services/orders';
import { UNMATCHED } from '../services/payouts';
import { moveCredit, payReferral, pointsOf } from '../services/rewards';
import { moveRiderCash } from '../services/settle';
import { trackingOf } from '../services/tracking';
import { countryRoutes } from './console-countries';
import { act, like, needPower, PAGE, paging, phoneLike, record } from './console';
import { toRule } from './console-settings';

const DAY = 86_400_000;
const REAL_ORDER = { review: { $ne: true } };
const ALCOHOL = /\b(beer|lager|wine|vodka|whisky|whiskey|gin|rum|brandy|tusker|chrome|konyagi|cigarette)\b/i;
const MEDICINE = /\b(amoxicillin|antibiotic|azithromycin|ciprofloxacin|codeine|tramadol|diazepam|insulin)\b/i;

async function orderRows(orders: OrderDoc[]): Promise<z.input<typeof adminOrderRow>[]> {
  const riders = await Rider.find({ _id: { $in: orders.flatMap((o) => o.riderId ?? []) } });
  const [people, shops] = await Promise.all([
    Account.find({ _id: { $in: [...orders.map((o) => o.customerId), ...riders.map((r) => r.accountId)] } }),
    Business.find({ _id: { $in: orders.map((o) => o.businessId) } }).select('name'),
  ]);
  const name = (id: Types.ObjectId | undefined) => people.find((p) => id && p._id.equals(id))?.name;
  return orders.map((o) => {
    const rider = riders.find((r) => o.riderId?.equals(r._id));
    return {
      id: String(o._id),
      number: o.number,
      placedAt: o.createdAt.toISOString(),
      customer: name(o.customerId) || 'Customer',
      estate: o.address?.estate ?? 'Pickup',
      business: shops.find((b) => b._id.equals(o.businessId))?.name ?? '',
      rider: rider
        ? (name(rider.accountId) ?? 'Rider')
        : o.deliveryMode === 'own_staff'
          ? 'Own staff'
          : o.deliveryMode === 'pickup' || !o.address
            ? 'Pickup'
            : isClosed(o.status)
              ? '–'
              : 'Waiting',
      total: o.total,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      status: o.status,
      flags: o.flags,
    };
  });
}

/** Whoever holds the documents: a business or a rider. */
const holderOf = async (kind: string, id: string) =>
  kind === 'business' ? Business.findById(id) : Rider.findById(id);
const documentsOf = (docs: { type: string; verified: boolean; expiresAt?: Date | null }[]) =>
  docs.map((d) => ({
    type: d.type as DocumentType,
    verified: d.verified,
    expiresAt: d.expiresAt?.toISOString() ?? null,
  }));

export function consoleOpsRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: operations', security: 'admin' } as const;
  const id = z.object({ id: objectId });
  const can = (req: Request, section: AdminSection) => ADMIN_ACCESS[adminOf(req).user.role].includes(section);

  // ---- Overview ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/overview',
    summary: 'Today across KIOSK, and what needs a person',
    use: requireSection('overview'),
    response: adminOverview,
    handler: async (_input, req) => {
      const today = dayStart();
      const lastWeek = { $gte: dayStart(7), $lt: new Date(Date.now() - 7 * DAY) };
      const counted = { ...REAL_ORDER, status: { $nin: ['cancelled', 'rejected'] } };
      const gmv = async (createdAt: object) =>
        (
          await Order.aggregate<{ n: number; total: number }>([
            { $match: { ...counted, createdAt } },
            { $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$subtotal' } } },
          ])
        )[0] ?? { n: 0, total: 0 };
      const late = new Date(Date.now() - DAY);
      const waiting = { status: 'pending', role: { $in: ['business', 'rider'] } } as const;
      const [
        now,
        before,
        online,
        busy,
        approvals,
        lateApprovals,
        hours,
        unmatched,
        refunds,
        payouts,
        tickets,
        margins,
        incidents,
        signIns,
      ] = await Promise.all([
        gmv({ $gte: today }),
        gmv(lastWeek),
        Rider.countDocuments({ status: { $ne: 'offline' } }),
        Rider.countDocuments({ status: 'on_delivery' }),
        RoleGrant.countDocuments(waiting),
        RoleGrant.countDocuments({ ...waiting, updatedAt: { $lt: late } }),
        Order.aggregate<{ _id: number; n: number }>([
          { $match: { ...counted, createdAt: { $gte: today } } },
          { $group: { _id: { $hour: { date: '$createdAt', timezone: zoneOffset() } }, n: { $sum: 1 } } },
        ]),
        Payment.find(UNMATCHED).select('amount'),
        Refund.find({ status: 'requested' }).select('amount'),
        Payout.countDocuments({ status: { $in: ['failed', 'unknown'] } }),
        Ticket.countDocuments({ status: 'open' }),
        marginNow(),
        // Payouts and unmatched money already have lines of their own below.
        Incident.find({
          open: true,
          key: { $nin: ['unmatched', 'payouts-business', 'payouts-rider', 'sign-ins'] },
        }).sort({
          level: 1,
          openedAt: 1,
        }),
        SignInEvent.countDocuments({ kind: 'refused', at: { $gte: late } }),
      ]);
      const sum = (rows: { amount: number }[]) => rows.reduce((n, r) => n + r.amount, 0);
      const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
      const attention: z.input<typeof adminOverview>['attention'] = [
        ...incidents.map((i) => ({ title: i.title, detail: i.detail, section: i.section })),
        ...(unmatched.length
          ? [
              {
                title: many(unmatched.length, 'unmatched M-Pesa payment'),
                detail: `${formatMoney(sum(unmatched))} waiting for a match`,
                section: 'transactions' as const,
              },
            ]
          : []),
        ...(payouts
          ? [
              {
                title: many(payouts, 'payout needs a person', 'payouts need a person'),
                detail: 'They failed, or Safaricom didn’t confirm them',
                section: 'payouts' as const,
              },
            ]
          : []),
        ...(lateApprovals
          ? [
              {
                title: many(lateApprovals, 'application over 24 h', 'applications over 24 h'),
                detail: 'Businesses and riders waiting to start',
                section: 'approvals' as const,
              },
            ]
          : []),
        ...(refunds.length
          ? [
              {
                title: many(refunds.length, 'refund to decide', 'refunds to decide'),
                detail: `${formatMoney(sum(refunds))} in total`,
                section: 'refunds' as const,
              },
            ]
          : []),
        ...(tickets
          ? [
              {
                title: many(tickets, 'open support ticket'),
                detail: 'Oldest first',
                section: 'support' as const,
              },
            ]
          : []),
        ...(margins.refused.length
          ? [
              {
                title: 'Some deliveries are being refused',
                detail: `They cost more than they earn and no subsidy covers them: ${margins.refused.join('; ')}`,
                section: 'zones' as const,
              },
            ]
          : []),
        ...(margins.subsidy.on && margins.subsidy.used >= margins.subsidy.budget * 0.8
          ? [
              {
                title: 'Delivery subsidy nearly used up',
                detail: `${formatMoney(margins.subsidy.used)} of ${margins.subsidy.budget.toLocaleString('en-KE')} for this ${margins.subsidy.period}`,
                section: 'finance' as const,
              },
            ]
          : []),
        ...(signIns
          ? [
              {
                title: many(signIns, 'suspicious sign-in refused', 'suspicious sign-ins refused'),
                detail: 'In the last 24 hours. The audit log says why.',
                section: 'compliance' as const,
              },
            ]
          : []),
      ].filter((a) => can(req, a.section));
      return {
        ordersToday: now.n,
        ordersLastWeek: before.n,
        gmvToday: now.total,
        gmvLastWeek: before.total,
        ridersOnline: online,
        ridersBusy: busy,
        approvalsWaiting: approvals,
        approvalsLate: lateApprovals,
        byHour: Array.from({ length: Math.floor(localMinutes(new Date()) / 60) + 1 }, (_, hour) => ({
          hour,
          orders: hours.find((h) => h._id === hour)?.n ?? 0,
        })),
        attention,
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/live',
    summary: 'Riders on delivery right now',
    use: adminSignedIn,
    response: adminLive,
    handler: async (_input, req) => {
      if (!can(req, 'riders')) await checkSection(req, 'orders');
      const jobs = await Job.find({ status: { $in: ['accepted', 'picked_up'] } })
        .sort({ acceptedAt: -1 })
        .limit(60);
      const riders = await Rider.find({ _id: { $in: jobs.flatMap((j) => j.riderId ?? []) } });
      const [people, shops, orders] = await Promise.all([
        Account.find({ _id: { $in: riders.map((r) => r.accountId) } }).select('name'),
        Business.find({ _id: { $in: jobs.map((j) => j.businessId) } }).select('name'),
        Order.find({ _id: { $in: jobs.flatMap((j) => j.drops.map((d) => d.orderId)) } }),
      ]);
      return {
        deliveries: await Promise.all(
          jobs.flatMap((j) => {
            const drop = j.drops.find((d) => d.status === 'waiting');
            const order = orders.find((o) => drop?.orderId.equals(o._id));
            const rider = riders.find((r) => j.riderId?.equals(r._id));
            if (!drop || !order || !rider) return [];
            return [
              trackingOf(order).then((tracking) => ({
                jobId: String(j._id),
                riderId: String(rider._id),
                order: order.number,
                rider: people.find((p) => p._id.equals(rider.accountId))?.name ?? 'Rider',
                route: `${shops.find((b) => b._id.equals(j.businessId))?.name ?? ''} → ${drop.estate}`,
                tracking,
              })),
            ];
          }),
        ),
      };
    },
  });

  // ---- Orders ----
  const orders = { ...common, use: requireSection('orders') } as const;
  api.route({
    ...orders,
    method: 'get',
    path: '/v1/admin/orders',
    summary: 'Every order, newest first',
    query: pageQuery,
    response: adminOrders,
    handler: async ({ query }) => {
      const views: Record<string, object> = {
        new: { status: 'pending' },
        preparing: { status: { $in: ['accepted', 'preparing', 'ready'] } },
        on_the_way: { status: { $in: ['rider_assigned', 'picked_up', 'on_the_way'] } },
        delivered: { status: 'delivered' },
        cancelled: { status: { $in: ['cancelled', 'rejected'] } },
        problem: {
          $or: [{ flags: { $elemMatch: { $nin: MARGIN_FLAGS } } }, { failReason: { $exists: true } }],
        },
        below_cost: { flags: 'rider_pay_over_fee' },
      };
      let search: object = {};
      if (query.q) {
        const [people, shops] = await Promise.all([
          Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] })
            .limit(200)
            .distinct('_id'),
          Business.find({ name: like(query.q) }).distinct('_id'),
        ]);
        search = {
          $and: [
            {
              $or: [
                { number: like(query.q) },
                { customerId: { $in: people } },
                { businessId: { $in: shops } },
              ],
            },
          ],
        };
      }
      const match = { ...REAL_ORDER, ...views[query.view], ...search };
      const { skip, limit } = paging(query.page);
      const [rows, total] = await Promise.all([
        Order.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Order.countDocuments(match),
      ]);
      return { rows: await orderRows(rows), total, page: query.page, pageSize: PAGE };
    },
  });
  api.route({
    ...orders,
    method: 'get',
    path: '/v1/admin/orders/:id',
    summary: 'One order in full. The delivery PIN is never included.',
    params: id,
    response: adminOrder,
    handler: async ({ params }, req) => {
      const o = await Order.findById(params.id);
      if (!o) throw notFound('Order not found.');
      const [[row], payments, customer] = await Promise.all([
        orderRows([o]),
        Payment.find({ orderId: o._id }).sort({ createdAt: 1 }),
        Account.findById(o.customerId),
      ]);
      return {
        ...row!,
        customerPhone: customer && !customer.deletion ? customer.phone : null,
        items: o.items.map((i) => ({
          name: [i.name, i.variant, ...i.addons.map((a) => a.label)].filter(Boolean).join(' · '),
          qty: i.qty,
          unitPrice: i.unitPrice,
        })),
        subtotal: o.subtotal,
        deliveryFee: o.deliveryFee,
        serviceFee: o.serviceFee,
        discount: o.discount,
        credit: o.credit,
        commissionPct: o.commissionPct,
        commission: o.commission,
        distanceKm: o.distanceKm ?? null,
        economics: o.economics ?? null,
        subsidy: o.subsidy ? { reserved: o.subsidy.reserved, used: o.subsidy.used ?? null } : null,
        deliveryMode: o.deliveryMode ?? null,
        closeReason: o.closeReason ?? null,
        failReason: o.failReason ?? null,
        history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
        payments: payments.map((p) => ({
          id: String(p._id),
          receipt: p.mpesaReceipt ?? null,
          amount: p.amount,
          status: p.status,
          at: p.createdAt.toISOString(),
        })),
        proofPhoto: Boolean(o.proofPhotoKey),
        canCancel: !isClosed(o.status),
        canUnassign: o.status === 'rider_assigned' && hasPower(adminOf(req).user.role, 'dispatch'),
      };
    },
  });
  api.route({
    ...orders,
    method: 'post',
    path: '/v1/admin/orders/:id/photo',
    summary: 'A short-lived link to the delivery photo',
    params: id,
    response: linkResponse,
    handler: async ({ params }, req) => {
      const order = await Order.findById(params.id);
      if (!order?.proofPhotoKey) throw notFound('There’s no photo for this order.');
      await record(req, 'Viewed a delivery photo', order.number);
      return { url: await deps.storage.getUrl(order.proofPhotoKey) };
    },
  });
  api.route({
    ...orders,
    method: 'post',
    path: '/v1/admin/orders/:id/unassign',
    summary: 'Take an order off a rider who isn’t coming, and offer it to others',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'dispatch');
      const order = await Order.findById(params.id);
      if (!order) throw notFound('Order not found.');
      const rider = await Rider.findById(order.riderId);
      const job = await act(req, `Took a job off a rider: ${body.reason}`, order.number, (session) =>
        takeBackJob(order._id, session),
      );
      for (const drop of job.drops) orderChanged(deps, drop.orderId);
      if (rider)
        deps.background(
          notify(
            deps,
            [rider.accountId],
            {
              title: 'A job was given to someone else',
              body: `KIOSK gave order ${order.number} to another rider. Go online when you’re ready for more.`,
              path: '/rider/jobs',
            },
            { to: 'rider', sms: true },
          ),
          'Rider notice',
        );
      return { ok: true as const };
    },
  });
  api.route({
    ...orders,
    method: 'post',
    path: '/v1/admin/orders/:id/cancel',
    summary: 'Cancel an order. A paid customer gets a refund to approve.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const order = await Order.findById(params.id);
      if (!order) throw notFound('Order not found.');
      await act(req, `Cancelled an order: ${body.reason}`, order.number, async (session) => {
        await closeOrder(
          { _id: params.id },
          ['pending', 'accepted', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way'],
          'cancelled',
          adminOf(req).user._id,
          body.reason,
          session,
        );
        await dropCancelled(order._id, session);
      });
      orderChanged(deps, order._id);
      return { ok: true as const };
    },
  });

  // ---- Zones ----
  const zones = { ...common, use: requireSection('zones') } as const;
  const zoneList = async (): Promise<z.input<typeof adminZones>> => {
    const [list, riders, recent, times, { mode, zoneFees }, margins] = await Promise.all([
      Zone.find(),
      Rider.aggregate<{ _id: string; n: number }>([
        { $match: { status: { $ne: 'offline' } } },
        { $group: { _id: '$estate', n: { $sum: 1 } } },
      ]),
      Order.aggregate<{ _id: string; n: number }>([
        { $match: { ...REAL_ORDER, createdAt: { $gte: new Date(Date.now() - 3_600_000) } } },
        { $group: { _id: '$address.estate', n: { $sum: 1 } } },
      ]),
      Order.aggregate<{ _id: string; minutes: number }>([
        { $match: { ...REAL_ORDER, status: 'delivered', deliveredAt: { $gte: dayStart(6) } } },
        {
          $group: {
            _id: '$address.estate',
            minutes: { $avg: { $divide: [{ $subtract: ['$deliveredAt', '$createdAt'] }, 60_000] } },
          },
        },
      ]),
      configAt('delivery'),
      marginNow(),
    ]);
    return {
      refused: margins.refused,
      feesUsed: mode === 'zone',
      zones: list.map((zone) => {
        const { estate, city, region } = zone;
        const minutes = times.find((t) => t._id === estate)?.minutes;
        return {
          id: String(zone._id),
          estate,
          city,
          region,
          ridersOnline: riders.find((r) => r._id === estate)?.n ?? 0,
          ordersLastHour: recent.find((r) => r._id === estate)?.n ?? 0,
          averageMinutes: minutes === undefined ? null : Math.round(minutes),
          deliveryFee: zoneFees[estate] ?? zone.deliveryFee,
          active: zone.active,
        };
      }),
    };
  };
  api.route({
    ...zones,
    method: 'get',
    path: '/v1/admin/zones',
    summary: 'Estates KIOSK serves, with live rider supply',
    response: adminZones,
    handler: zoneList,
  });
  api.route({
    ...zones,
    method: 'post',
    path: '/v1/admin/zones/:id',
    summary: 'Pause or resume deliveries to an estate',
    params: id,
    body: zoneBody,
    response: adminZones,
    handler: async ({ params, body }, req) => {
      const zone = await Zone.findById(params.id);
      if (!zone) throw notFound('Zone not found.');
      await act(req, `${body.active ? 'Opened' : 'Paused'} deliveries`, zone.estate, (session) =>
        Zone.updateOne({ _id: zone._id }, { $set: body }, { session }),
      );
      return zoneList();
    },
  });

  countryRoutes(api, deps, zoneList);

  // ---- Businesses ----
  const businesses = { ...common, use: requireSection('businesses') } as const;
  const owners = async (ids: Types.ObjectId[]) => {
    const grants = await RoleGrant.find({ businessId: { $in: ids }, role: 'business', staffRole: 'owner' });
    const people = await Account.find({ _id: { $in: grants.map((g) => g.accountId) } });
    return (businessId: Types.ObjectId) => {
      const grant = grants.find((g) => g.businessId?.equals(businessId));
      return people.find((p) => grant?.accountId.equals(p._id));
    };
  };
  api.route({
    ...businesses,
    method: 'get',
    path: '/v1/admin/businesses',
    summary: 'Businesses',
    query: pageQuery,
    response: adminBusinesses,
    handler: async ({ query }) => {
      const match = {
        ...REAL_ORDER,
        ...(['active', 'pending', 'suspended'].includes(query.view) && {
          status: query.view as 'active' | 'pending' | 'suspended',
        }),
        ...((CATEGORY_KEYS as string[]).includes(query.view) && { category: query.view as Category }),
        ...(query.q && { name: like(query.q) }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, active, rules] = await Promise.all([
        Business.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Business.countDocuments(match),
        Business.countDocuments({ ...REAL_ORDER, status: 'active' }),
        CommissionRule.find({ effectiveFrom: { $lte: new Date() } }),
      ]);
      const [ownerOf, counts] = await Promise.all([
        owners(rows.map((b) => b._id)),
        Order.aggregate<{ _id: Types.ObjectId; n: number }>([
          { $match: { businessId: { $in: rows.map((b) => b._id) }, createdAt: { $gte: dayStart(29) } } },
          { $group: { _id: '$businessId', n: { $sum: 1 } } },
        ]),
      ]);
      return {
        rows: rows.map((b) => ({
          id: String(b._id),
          name: b.name,
          owner: ownerOf(b._id)?.name ?? '',
          category: b.category,
          estate: b.estate,
          rating: b.rating ?? null,
          orders30: counts.find((c) => c._id.equals(b._id))?.n ?? 0,
          commissionPct: pickRate(rules, b, new Date()).pct,
          status: b.status,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
        active,
      };
    },
  });
  api.route({
    ...businesses,
    method: 'get',
    path: '/v1/admin/businesses/:id',
    summary: 'One business',
    params: id,
    response: adminBusiness,
    handler: async ({ params }, req) => {
      const b = await Business.findById(params.id);
      if (!b) throw notFound('Business not found.');
      const [ownerOf, rate, rules, orders30, plan, owed] = await Promise.all([
        owners([b._id]),
        commissionFor(b),
        CommissionRule.find({ businessId: b._id }).sort({ effectiveFrom: -1 }),
        Order.countDocuments({ businessId: b._id, createdAt: { $gte: dayStart(29) } }),
        Subscription.findOne({ businessId: b._id }),
        can(req, 'finance') ? balance('business_payable', { businessId: b._id, ...REAL }) : null,
      ]);
      const owner = ownerOf(b._id);
      return {
        id: String(b._id),
        name: b.name,
        owner: owner?.name ?? '',
        ownerPhone: owner?.phone ?? '',
        category: b.category,
        estate: b.estate,
        rating: b.rating ?? null,
        orders30,
        commissionPct: rate.pct,
        status: b.status,
        branchOf: b.parentId ? ((await Business.findById(b.parentId))?.name ?? null) : null,
        landmark: b.landmark,
        hours: `${b.opensAt} to ${b.closesAt}`,
        phone: b.phone ?? null,
        till: `${b.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${b.till}`,
        kraPin: b.kraPin,
        documents: documentsOf(b.documents),
        rules: rules.map((r) => toRule(r, b.name, rules)),
        owed,
        payoutHold: b.payoutHold,
        plan: plan?.plan ?? 'free',
      };
    },
  });
  const tellOwner = async (businessId: Types.ObjectId, title: string, body: string) => {
    const owner = (await owners([businessId]))(businessId);
    if (owner)
      deps.background(notify(deps, [owner._id], { title, body }, { to: 'business', sms: true }), title);
  };
  api.route({
    ...businesses,
    method: 'post',
    path: '/v1/admin/businesses/:id/status',
    summary: 'Suspend a business or let it trade again',
    params: id,
    body: businessStatusBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'suspend');
      const business = await Business.findById(params.id);
      if (!business) throw notFound('Business not found.');
      // A branch waits here for its first yes. A new business waits on the Approvals page, with its papers.
      const from =
        body.status === 'suspended'
          ? 'active'
          : business.parentId && business.status === 'pending'
            ? 'pending'
            : 'suspended';
      await act(
        req,
        `${body.status === 'suspended' ? 'Suspended' : 'Reinstated'} a business: ${body.reason}`,
        business.name,
        async (session) => {
          const done = await Business.updateOne(
            { _id: business._id, status: from },
            { $set: { status: body.status, ...(body.status === 'suspended' && { open: false }) } },
            { session },
          );
          if (!done.modifiedCount) throw new ApiError(409, 'NO_CHANGE', `This business isn’t ${from}.`);
        },
      );
      await tellOwner(
        business._id,
        body.status === 'suspended' ? 'Your shop is paused' : 'Your shop is open again',
        body.status === 'suspended'
          ? `${business.name} has been paused on KIOSK: ${body.reason}`
          : `${business.name} can trade on KIOSK again. Open the app to go live.`,
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...businesses,
    method: 'post',
    path: '/v1/admin/businesses/:id/till',
    summary: 'Change where a business is paid, after checking it is really theirs',
    params: id,
    body: tillBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'tills');
      const business = await Business.findById(params.id);
      if (!business) throw notFound('Business not found.');
      await act(
        req,
        `Changed payout destination from ${business.tillKind} ${business.till} to ${body.tillKind} ${body.till}: ${body.reason}`,
        business.name,
        (session) =>
          Business.updateOne(
            { _id: business._id },
            { $set: { till: body.till, tillKind: body.tillKind } },
            { session },
          ),
      );
      // If this wasn't the owner's doing, they need to know straight away.
      await tellOwner(
        business._id,
        'Payout number changed',
        `Payouts for ${business.name} now go to ${body.tillKind} ${body.till}. Not you? Contact KIOSK support now.`,
      );
      return { ok: true as const };
    },
  });

  // ---- Documents: only the people who verify that kind of applicant ----
  const docParams = z.object({ kind: z.enum(['business', 'rider']), id: objectId });
  const docs = { ...common, use: adminSignedIn, params: docParams } as const;
  const checkDocs = (req: Request, kind: 'business' | 'rider') =>
    checkSection(req, kind === 'business' ? 'approvals' : 'riders');
  api.route({
    ...docs,
    method: 'post',
    path: '/v1/admin/documents/:kind/:id/link',
    summary: 'A link to one private document that stops working after five minutes',
    body: documentLinkBody,
    response: linkResponse,
    handler: async ({ params, body }, req) => {
      await checkDocs(req, params.kind);
      const holder = await holderOf(params.kind, params.id);
      const found = holder?.documents.find((d) => d.type === body.type);
      if (!found) throw notFound('That document hasn’t been sent.');
      await record(req, `Viewed a ${body.type.replace('_', ' ')}`, `${params.kind} ${params.id}`);
      return { url: await deps.storage.getUrl(found.fileKey) };
    },
  });
  api.route({
    ...docs,
    method: 'post',
    path: '/v1/admin/documents/:kind/:id/expiry',
    summary: 'Note when a document runs out',
    body: documentExpiryBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await checkDocs(req, params.kind);
      await act(
        req,
        `Set ${body.type.replace('_', ' ')} expiry to ${body.expiresOn}`,
        `${params.kind} ${params.id}`,
        async (session) => {
          const holder = await holderOf(params.kind, params.id);
          const found = holder?.documents.find((d) => d.type === body.type);
          if (!holder || !found) throw notFound('That document hasn’t been sent.');
          found.expiresAt = new Date(`${body.expiresOn}T20:59:59Z`);
          await holder.save({ session });
        },
      );
      return { ok: true as const };
    },
  });

  // ---- Riders ----
  const riders = { ...common, use: requireSection('riders') } as const;
  type RiderDoc = InstanceType<typeof Rider>;
  const documentState = (r: RiderDoc) => {
    const needed: readonly string[] = REQUIRED_DOCUMENTS[r.vehicle === 'bicycle' ? 'bicycle' : 'rider'];
    const soonest = Math.min(...r.documents.map((d) => d.expiresAt?.getTime() ?? Infinity));
    if (soonest < Date.now()) return 'expired' as const;
    if (needed.some((t) => !r.documents.some((d) => d.type === t))) return 'missing' as const;
    if (r.documents.some((d) => !d.verified)) return 'waiting' as const;
    return soonest < Date.now() + 30 * DAY ? ('due' as const) : ('verified' as const);
  };
  const riderRow = (
    r: RiderDoc,
    person: { name: string; phone: string } | undefined,
    earnedToday: number,
  ) => ({
    id: String(r._id),
    name: person?.name ?? '',
    phone: person?.phone ?? '',
    vehicle: r.vehicle,
    plate: r.plate ?? null,
    estate: r.estate,
    status: r.status,
    suspended: r.suspended,
    rating: r.rating ?? null,
    earnedToday,
    cashInHand: r.cashInHand,
    documents: documentState(r),
  });
  const earnedOn = (riderId: Types.ObjectId) =>
    sumOf({ type: 'rider_earning', riderId, at: { $gte: dayStart() } });

  api.route({
    ...riders,
    method: 'get',
    path: '/v1/admin/riders',
    summary: 'Approved riders',
    query: pageQuery,
    response: adminRiders,
    handler: async ({ query }) => {
      const views: Record<string, object> = {
        online: { status: 'online' },
        on_delivery: { status: 'on_delivery' },
        offline: { status: 'offline' },
        suspended: { suspended: true },
        documents: { 'documents.expiresAt': { $lt: new Date(Date.now() + 30 * DAY) } },
        cash: { cashInHand: { $gt: 0 } },
      };
      const approved = await RoleGrant.find({ role: 'rider', status: 'approved' }).distinct('riderId');
      const people = query.q
        ? await Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }).distinct(
            '_id',
          )
        : [];
      const match = {
        _id: { $in: approved },
        ...views[query.view],
        ...(query.q && { $or: [{ accountId: { $in: people } }, { plate: like(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, online, applications] = await Promise.all([
        Rider.find(match).sort({ status: -1, _id: 1 }).skip(skip).limit(limit),
        Rider.countDocuments(match),
        Rider.countDocuments({ status: { $ne: 'offline' } }),
        RoleGrant.countDocuments({ role: 'rider', status: 'pending' }),
      ]);
      const accounts = await Account.find({ _id: { $in: rows.map((r) => r.accountId) } });
      return {
        rows: await Promise.all(
          rows.map(async (r) =>
            riderRow(
              r,
              accounts.find((a) => a._id.equals(r.accountId)),
              await earnedOn(r._id),
            ),
          ),
        ),
        total,
        page: query.page,
        pageSize: PAGE,
        verified: approved.length,
        online,
        applications,
      };
    },
  });
  api.route({
    ...riders,
    method: 'get',
    path: '/v1/admin/riders/:id',
    summary: 'One rider',
    params: id,
    response: adminRider,
    handler: async ({ params }, req) => {
      const r = await Rider.findById(params.id);
      if (!r) throw notFound('Rider not found.');
      const [person, today, jobs, owed] = await Promise.all([
        Account.findById(r.accountId),
        earnedOn(r._id),
        Job.find({ riderId: r._id }).sort({ createdAt: -1 }).limit(10),
        can(req, 'finance') ? balance('rider_payable', { riderId: r._id, ...REAL }) : null,
      ]);
      return {
        ...riderRow(r, person ?? undefined, today),
        documentList: documentsOf(r.documents),
        owed,
        payoutHold: r.payoutHold,
        drops: r.drops,
        onTimePct: r.drops ? Math.round((1 - r.lateDrops / r.drops) * 100) : (r.onTimePct ?? null),
        recent: jobs.map((j) => ({
          id: String(j._id),
          at: (j.finishedAt ?? j.acceptedAt ?? j.createdAt).toISOString(),
          drops: j.drops.length,
          earnings: j.earnings,
          status: j.status,
        })),
      };
    },
  });
  api.route({
    ...riders,
    method: 'post',
    path: '/v1/admin/riders/:id/suspend',
    summary: 'Stop a rider taking jobs, or let them start again',
    params: id,
    body: suspendBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'suspend');
      const rider = await Rider.findById(params.id);
      if (!rider) throw notFound('Rider not found.');
      await act(
        req,
        `${body.suspended ? 'Suspended' : 'Reinstated'} a rider: ${body.reason}`,
        params.id,
        async (session) => {
          await Rider.updateOne({ _id: rider._id }, { $set: { suspended: body.suspended } }, { session });
          // Someone mid-delivery finishes it; they just can't take another.
          if (body.suspended)
            await Rider.updateOne(
              { _id: rider._id, status: 'online' },
              { $set: { status: 'offline' }, $unset: { lastLocation: 1, lastSeenAt: 1 } },
              { session },
            );
        },
      );
      deps.background(
        notify(
          deps,
          [rider.accountId],
          body.suspended
            ? { title: 'Your rider account is on hold', body: `You can’t take new jobs: ${body.reason}` }
            : { title: 'You can ride again', body: 'Your rider account is active. Go online to get jobs.' },
          { to: 'rider', sms: true },
        ),
        'Rider notice',
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/riders/:id/cash',
    summary: 'Record cash a rider handed in at the office',
    params: id,
    body: cashReceivedBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'cash');
      const rider = await Rider.findById(params.id);
      if (!rider) throw notFound('Rider not found.');
      try {
        await act(
          req,
          `Received ${formatMoney(body.amount)} cash from a rider`,
          params.id,
          async (session) => {
            await lockPayee(rider._id, session);
            await moveRiderCash(rider._id, -body.amount, session);
            await post(
              [
                {
                  key: `cash-office:${body.key}`,
                  type: 'cash_handed_in',
                  debit: 'bank',
                  credit: 'rider_cash',
                  amount: body.amount,
                  riderId: rider._id,
                  reference: body.note || 'Handed in at the office',
                },
              ],
              adminOf(req).user.email,
              session,
            );
          },
        );
      } catch (err) {
        if ((err as { code?: number }).code === 11000)
          throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
        throw err;
      }
      return { ok: true as const };
    },
  });

  // ---- Customers ----
  const customers = { ...common, use: requireSection('customers') } as const;
  const customerRows = async (people: InstanceType<typeof Account>[]) => {
    const ids = people.map((p) => p._id);
    const [sums, addresses, failed] = await Promise.all([
      Order.aggregate<{ _id: Types.ObjectId; n: number; spent: number; bad: number }>([
        { $match: { customerId: { $in: ids } } },
        {
          $group: {
            _id: '$customerId',
            n: { $sum: 1 },
            spent: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$total', 0] } },
            bad: { $sum: { $cond: [{ $ifNull: ['$failReason', false] }, 1, 0] } },
          },
        },
      ]),
      Address.find({ accountId: { $in: ids } }).sort({ createdAt: 1 }),
      Payment.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { status: 'failed', createdAt: { $gte: dayStart(29) } } },
        { $lookup: { from: 'orders', localField: 'orderId', foreignField: '_id', as: 'order' } },
        { $match: { 'order.customerId': { $in: ids } } },
        { $group: { _id: { $first: '$order.customerId' }, n: { $sum: 1 } } },
      ]),
    ]);
    return people.map((p) => {
      const s = sums.find((x) => x._id.equals(p._id));
      const failures = failed.find((x) => x._id.equals(p._id))?.n ?? 0;
      return {
        id: String(p._id),
        name: p.name || 'Hasn’t given a name',
        phone: p.phone,
        estate: addresses.find((a) => a.accountId.equals(p._id))?.estate ?? '–',
        orders: s?.n ?? 0,
        spent: s?.spent ?? 0,
        joinedAt: p.createdAt.toISOString(),
        flag: s?.bad
          ? `${s.bad} failed ${s.bad === 1 ? 'delivery' : 'deliveries'}`
          : failures >= 3
            ? `${failures} failed payments`
            : null,
      };
    });
  };
  api.route({
    ...customers,
    method: 'get',
    path: '/v1/admin/customers',
    summary: 'Customer accounts',
    query: pageQuery,
    response: adminCustomers,
    handler: async ({ query }) => {
      let only: object = {};
      if (query.view === 'new') only = { createdAt: { $gte: dayStart(6) } };
      if (query.view === 'flagged')
        only = { _id: { $in: await Order.find({ failReason: { $exists: true } }).distinct('customerId') } };
      if (query.view === 'frequent') {
        const many = await Order.aggregate<{ _id: Types.ObjectId }>([
          { $match: { ...REAL_ORDER, createdAt: { $gte: dayStart(29) } } },
          { $group: { _id: '$customerId', n: { $sum: 1 } } },
          { $match: { n: { $gte: 4 } } },
        ]);
        only = { _id: { $in: many.map((m) => m._id) } };
      }
      const match = {
        deletion: { $exists: false },
        ...only,
        ...(query.q && { $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [people, total] = await Promise.all([
        Account.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Account.countDocuments(match),
      ]);
      return { rows: await customerRows(people), total, page: query.page, pageSize: PAGE };
    },
  });
  api.route({
    ...customers,
    method: 'get',
    path: '/v1/admin/customers/:id',
    summary: 'One customer, with rewards and recent orders',
    params: id,
    response: adminCustomer,
    handler: async ({ params }) => {
      const person = await Account.findOne({ _id: params.id, deletion: { $exists: false } });
      if (!person) throw notFound('Customer not found.');
      const [[row], points, moves, recent] = await Promise.all([
        customerRows([person]),
        pointsOf(person._id),
        CreditMove.find({ accountId: person._id }).sort({ createdAt: -1 }).limit(20),
        Order.find({ customerId: person._id }).sort({ createdAt: -1 }).limit(10),
      ]);
      return {
        ...row!,
        credit: person.credit,
        points: points.balance,
        creditMoves: moves.map((m) => ({ at: m.createdAt.toISOString(), kind: m.kind, change: m.change })),
        recent: await orderRows(recent),
      };
    },
  });
  api.route({
    ...customers,
    method: 'post',
    path: '/v1/admin/customers/:id/credit',
    summary: 'Give KIOSK credit as an apology. KIOSK pays for it.',
    params: id,
    body: creditBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const person = await Account.findOne({ _id: params.id, deletion: { $exists: false } });
      if (!person) throw notFound('Customer not found.');
      const key = `goodwill:${body.key}`;
      try {
        await act(
          req,
          `Gave ${formatMoney(body.amount)} credit: ${body.reason}`,
          params.id,
          async (session) => {
            await moveCredit(person._id, body.amount, 'goodwill', key, session);
            await post(
              [
                {
                  key,
                  type: 'refund',
                  debit: 'refund_loss',
                  credit: 'customer_credit',
                  amount: body.amount,
                  accountId: person._id,
                  reference: 'Goodwill credit',
                },
              ],
              adminOf(req).user.email,
              session,
            );
          },
        );
      } catch (err) {
        if ((err as { code?: number }).code === 11000)
          throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
        throw err;
      }
      return { ok: true as const };
    },
  });

  // ---- Categories ----
  const categories = { ...common, use: requireSection('categories'), response: adminCategories } as const;
  const categoryList = async (): Promise<z.input<typeof adminCategories>> => {
    const [config, counts] = await Promise.all([
      configAt('catalog'),
      Business.aggregate<{ _id: string; n: number }>([
        { $match: { status: 'active', ...REAL_ORDER } },
        { $group: { _id: '$category', n: { $sum: 1 } } },
      ]),
    ]);
    return {
      categories: [...new Set([...config.order, ...CATEGORY_KEYS])].map((key) => ({
        key,
        label: CATEGORIES.find((c) => c.key === key)!.label,
        businesses: counts.find((c) => c._id === key)?.n ?? 0,
        shown: !config.hidden.includes(key),
      })),
    };
  };
  api.route({
    ...categories,
    method: 'get',
    path: '/v1/admin/categories',
    summary: 'Categories in the order customers see them',
    handler: categoryList,
  });
  api.route({
    ...categories,
    method: 'put',
    path: '/v1/admin/categories',
    summary: 'Change the order, or hide a category',
    body: categoriesBody,
    handler: async ({ body }, req) => {
      await act(
        req,
        'Changed the categories',
        body.hidden.length ? `Hidden: ${body.hidden.join(', ')}` : 'All shown',
        (session) => saveConfig('catalog', body, new Date(), adminOf(req).user.email, undefined, session),
      );
      return categoryList();
    },
  });

  // ---- Products ----
  const products = { ...common, use: requireSection('products') } as const;
  api.route({
    ...products,
    method: 'get',
    path: '/v1/admin/products',
    summary: 'Listings flagged by customers or automatic checks',
    query: pageQuery,
    response: adminProducts,
    handler: async ({ query }) => {
      const unmarked = [
        { name: ALCOHOL, 'flags.ageRestricted': { $ne: true } },
        { name: MEDICINE, 'flags.prescription': { $ne: true } },
      ];
      const views: Record<string, object> = {
        flagged: { $or: [{ reports: { $gt: 0 } }, ...unmarked] },
        prescription: { 'flags.prescription': true },
        age: { 'flags.ageRestricted': true },
        hidden: { blocked: true },
      };
      const match = { $and: [views[query.view] ?? {}, query.q ? { name: like(query.q) } : {}] };
      const { skip, limit } = paging(query.page);
      const [rows, total] = await Promise.all([
        Product.find(match).sort({ reports: -1, name: 1 }).skip(skip).limit(limit),
        Product.countDocuments(match),
      ]);
      const [shops, reports] = await Promise.all([
        Business.find({ _id: { $in: rows.map((p) => p.businessId) } }).select('name'),
        ProductReport.find({ productId: { $in: rows.map((p) => p._id) } }).sort({ createdAt: -1 }),
      ]);
      const REASONS: Record<string, string> = {
        wrong_price: 'Price looks wrong',
        wrong_photo: 'Photo mismatch',
        not_allowed: 'Shouldn’t be sold',
        other: 'Something else',
      };
      return {
        rows: rows.map((p) => ({
          id: String(p._id),
          name: p.name,
          business: shops.find((b) => b._id.equals(p.businessId))?.name ?? '',
          price: p.price,
          reason: p.reports
            ? (REASONS[reports.find((r) => r.productId.equals(p._id))?.reason ?? ''] ?? 'Reported')
            : ALCOHOL.test(p.name) && !p.flags?.ageRestricted
              ? 'Looks age restricted'
              : MEDICINE.test(p.name) && !p.flags?.prescription
                ? 'Looks prescription only'
                : '',
          reports: p.reports,
          prescription: p.flags?.prescription ?? false,
          ageRestricted: p.flags?.ageRestricted ?? false,
          blocked: p.blocked,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
  api.route({
    ...products,
    method: 'post',
    path: '/v1/admin/products/:id',
    summary: 'Hide or mark a listing',
    params: id,
    body: productActionBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const [label, set] = {
        hide: ['Hid a listing', { blocked: true, available: false, reports: 0 }],
        show: ['Allowed a listing again', { blocked: false }],
        prescription: ['Marked a listing prescription only', { 'flags.prescription': true, reports: 0 }],
        age: ['Marked a listing 18+', { 'flags.ageRestricted': true, reports: 0 }],
        dismiss: ['Dismissed reports on a listing', { reports: 0 }],
      }[body.action] as [string, object];
      const product = await Product.findById(params.id);
      if (!product) throw notFound('Product not found.');
      await act(req, label, product.name, (session) =>
        Product.updateOne({ _id: product._id }, { $set: set }, { session }),
      );
      return { ok: true as const };
    },
  });

  // ---- Promotions, advertising and referrals ----
  const promotions = { ...common, use: requireSection('promotions'), response: adminPromotions } as const;
  const promotionList = async (): Promise<z.input<typeof adminPromotions>> => {
    const now = new Date();
    const [codes, campaigns, held, waiting, rewarded, spent] = await Promise.all([
      Promotion.find({ businessId: { $exists: false } })
        .sort({ createdAt: -1 })
        .limit(100),
      Campaign.find().sort({ createdAt: -1 }).limit(50),
      Referral.find({ status: 'held' }).sort({ updatedAt: 1 }).limit(100),
      Referral.countDocuments({ status: 'waiting' }),
      Referral.countDocuments({ status: 'rewarded' }),
      sumOf({ type: 'referral_reward' }),
    ]);
    const [shops, people] = await Promise.all([
      Business.find({ _id: { $in: campaigns.map((c) => c.businessId) } }).select('name'),
      Account.find({ _id: { $in: held.flatMap((r) => [r.referrerId, r.friendId]) } }).select('name'),
    ]);
    const name = (x: Types.ObjectId) => people.find((p) => p._id.equals(x))?.name || 'Customer';
    return {
      promotions: codes.map((p) => {
        const used = p.budget ? p.spent / p.budget : 0;
        return {
          id: String(p._id),
          code: p.code ?? null,
          name: p.name,
          who: [
            p.firstOrderOnly ? 'New customers' : 'Everyone',
            ...(p.estates.length ? [p.estates.join(', ')] : []),
          ].join(' · '),
          redemptions: p.redemptions,
          spent: p.spent,
          budget: p.budget ?? null,
          startsAt: p.startsAt.toISOString(),
          endsAt: p.endsAt.toISOString(),
          state:
            p.endsAt <= now
              ? ('ended' as const)
              : !p.active
                ? ('paused' as const)
                : p.startsAt > now
                  ? ('scheduled' as const)
                  : used >= 1
                    ? ('spent' as const)
                    : used >= 0.85
                      ? ('nearly_spent' as const)
                      : ('running' as const),
        };
      }),
      campaigns: campaigns.map((c) => ({
        id: String(c._id),
        business: shops.find((b) => b._id.equals(c.businessId))?.name ?? '',
        placement: c.placement,
        title: c.title,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
        budget: c.budget,
        status: c.status,
        impressions: c.impressions,
        clicks: c.clicks,
      })),
      referrals: {
        waiting,
        rewarded,
        spent,
        held: held.map((r) => ({
          id: String(r._id),
          referrer: name(r.referrerId),
          friend: name(r.friendId),
          reason: r.reason ?? '',
          at: r.updatedAt.toISOString(),
        })),
      },
    };
  };
  api.route({
    ...promotions,
    method: 'get',
    path: '/v1/admin/promotions',
    summary: 'KIOSK’s own codes, advertising campaigns and referrals',
    handler: promotionList,
  });
  api.route({
    ...promotions,
    method: 'post',
    path: '/v1/admin/promotions',
    summary: 'Start a code that KIOSK pays for, with a budget it can’t pass',
    status: 201,
    body: newPromotionBody,
    handler: async ({ body }, req) => {
      const { maxDiscount, perCustomer, maxUses, startsAt, endsAt, ...rest } = body;
      const limits = await configAt('promotions');
      if (rest.type === 'percent' && rest.value > limits.maxPercent)
        throw new ApiError(400, 'TOO_BIG', `Offers can be up to ${limits.maxPercent}% off.`);
      if (Date.parse(endsAt) - Date.parse(startsAt) > limits.maxDaysLong * DAY)
        throw new ApiError(400, 'TOO_LONG', `Offers can run for up to ${limits.maxDaysLong} days.`);
      if (await Promotion.exists({ code: rest.code, active: true }))
        throw new ApiError(409, 'CODE_TAKEN', 'That code is already in use.');
      await act(
        req,
        `Started a promotion with a budget of ${formatMoney(rest.budget)}`,
        rest.code,
        (session) =>
          Promotion.create(
            [
              {
                ...rest,
                startsAt: new Date(startsAt),
                endsAt: new Date(endsAt),
                ...(maxDiscount && { maxDiscount }),
                ...(perCustomer && { perCustomer }),
                ...(maxUses && { maxUses }),
              },
            ],
            { session },
          ),
      );
      return promotionList();
    },
  });
  api.route({
    ...promotions,
    method: 'post',
    path: '/v1/admin/promotions/:id/active',
    summary: 'Pause or resume a code',
    params: id,
    body: z.strictObject({ active: z.boolean() }),
    handler: async ({ params, body }, req) => {
      const promotion = await Promotion.findOne({ _id: params.id, businessId: { $exists: false } });
      if (!promotion) throw notFound('Promotion not found.');
      if (
        body.active &&
        promotion.code &&
        (await Promotion.exists({ code: promotion.code, active: true, _id: { $ne: promotion._id } }))
      )
        throw new ApiError(409, 'CODE_TAKEN', 'A newer promotion is using that code.');
      await act(
        req,
        `${body.active ? 'Resumed' : 'Paused'} a promotion`,
        promotion.code ?? promotion.name,
        (session) => Promotion.updateOne({ _id: promotion._id }, { $set: body }, { session }),
      );
      return promotionList();
    },
  });
  api.route({
    ...promotions,
    method: 'post',
    path: '/v1/admin/campaigns/:id',
    summary: 'Approve, refuse or stop an advertising campaign',
    params: id,
    body: campaignDecisionBody,
    handler: async ({ params, body }, req) => {
      const { email } = adminOf(req).user;
      await act(
        req,
        `Campaign: ${body.action}${body.note ? `, ${body.note}` : ''}`,
        params.id,
        async (session) => {
          if (body.action === 'stop') await stopCampaign({ _id: params.id }, email, session);
          else
            await decideCampaign(
              params.id,
              { approve: body.action === 'approve', note: body.note },
              email,
              session,
            );
        },
      );
      return promotionList();
    },
  });
  api.route({
    ...promotions,
    method: 'post',
    path: '/v1/admin/referrals/:id',
    summary: 'Pay or refuse a referral that was held for checking',
    params: id,
    body: referralDecisionBody,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const referral = await Referral.findOne({ _id: params.id, status: 'held' });
      if (!referral) throw new ApiError(409, 'ALREADY_DECIDED', 'This referral has already been decided.');
      await act(req, `${body.approve ? 'Paid' : 'Refused'} a held referral`, params.id, async (session) => {
        if (body.approve) return payReferral(referral._id, adminOf(req).user.email, session);
        const done = await Referral.updateOne(
          { _id: referral._id, status: 'held' },
          { $set: { status: 'refused' } },
          { session },
        );
        if (!done.modifiedCount) throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
      });
      return promotionList();
    },
  });

  // ---- Pickers for report filters ----
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'get',
    path: '/v1/admin/lookup',
    summary: 'Find a business, rider or customer by name',
    query: lookupQuery,
    response: lookupResponse,
    handler: async ({ query }, req) => {
      await checkSection(req, 'reports');
      if (query.kind === 'business')
        return {
          options: (
            await Business.find(query.q ? { name: like(query.q) } : {})
              .sort({ name: 1 })
              .limit(20)
          ).map((b) => ({ id: String(b._id), label: b.name })),
        };
      const people = await Account.find({
        deletion: { $exists: false },
        ...(query.q && { $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }),
      }).limit(query.kind === 'customer' ? 20 : 500);
      if (query.kind === 'customer')
        return { options: people.map((p) => ({ id: String(p._id), label: `${p.name} · ${p.phone}` })) };
      const found = await Rider.find({ accountId: { $in: people.map((p) => p._id) } }).limit(20);
      return {
        options: found.map((r) => ({
          id: String(r._id),
          label: people.find((p) => p._id.equals(r.accountId))?.name ?? '',
        })),
      };
    },
  });
}
