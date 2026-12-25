import { availabilityOf, hoursForShop, setTimezone, zoneOf } from '../services/hours';
import { saveDocuments } from '../services/applications';
import { sql } from 'drizzle-orm';
import { addUp, rows, type DocOf } from '../database/model';
import * as t from '../models';
import type { adminOrderRow } from '@kiosk/validation';
import { isDuplicate } from '../db';
import {
  CLOSED_ORDER_STATUSES,
  RECIPIENT_REPORTS,
  REQUIRED_DOCUMENTS,
  type DocumentType,
} from '@kiosk/shared-types';
import { formatMoney, maskCode, maskPhone } from '@kiosk/utilities';
import {
  adminBusiness,
  adminBusinesses,
  adminCustomers,
  adminLive,
  adminOrder,
  correctAddressBody,
  adminOrders,
  adminProducts,
  adminPromotions,
  adminRider,
  adminRiders,
  adminZones,
  doneResponse,
  businessStatusBody,
  campaignDecisionBody,
  cashReceivedBody,
  creditBody,
  documentExpiryBody,
  documentLinkBody,
  linkResponse,
  lookupQuery,
  lookupResponse,
  newPromotionBody,
  promotionStarted,
  objectId,
  okResponse,
  pageQuery,
  productActionBody,
  reasonBody,
  referralDecisionBody,
  suspendBody,
  tillBody,
  timezoneBody,
  zoneBody,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { Address, Promotion, Zone } from '../models/commerce';
import { Job } from '../models/delivery';
import { Campaign, CommissionRule, Referral, Subscription } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import {
  Business,
  Order,
  Product,
  ProductReport,
  Rider,
  ShopHourChange,
  type OrderDoc,
} from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { lastContacts, NEVER_ORDERED } from '../services/contacts';
import { commissionFor, configAt, pickRate } from '../services/config';
import { OrderChange, RecipientNotice, RiskEvent } from '../models/recipients';
import { flagOf } from '../services/recipients';
import { MARGIN_FLAGS, marginNow } from '../services/margin';
import { orderChanged } from '../services/events';
import { dayStart, REAL, sumOf } from '../services/finance';
import { decideCampaign, stopCampaign } from '../services/growth';
import { dropCancelled, dropOf, dueAt, takeBackJob } from '../services/jobs';
import { balance, lockPayee, post } from '../services/ledger';
import { notify } from '../services/notify';
import { closeOrder, isClosed } from '../services/orders';
import { moveCredit, payReferral } from '../services/rewards';
import { moveRiderCash } from '../services/settle';
import { activeCustomer, openShops, VIEWS } from '../services/now';
import { HAS_ISSUE, longPaused, SOLD_LATELY, unanswered } from '../services/widgets';
import { TOO_OLD, trackingOf } from '../services/tracking';
import { centres } from '../services/zones';
import { countryNow } from '../country';
import { Case } from '../models/care';
import { count } from '../services/rate-limit';
import { categoryRows } from '../services/categories';
import { ALCOHOL } from '../services/restricted';
import { countryRoutes } from './console-countries';
import {
  act,
  can,
  like,
  may,
  needPower,
  PAGE,
  paging,
  phoneLike,
  record,
  ticketsOf,
  twoPeople,
} from './console';
import { toRule } from './console-settings';

const DAY = 86_400_000;
/** How many times above or below the middle price of its category makes a price worth asking about. */
const ODD = 10;
const REAL_ORDER = { review: { $ne: true } };
const MEDICINE = /\b(amoxicillin|antibiotic|azithromycin|ciprofloxacin|codeine|tramadol|diazepam|insulin)\b/i;

export async function orderRows(orders: OrderDoc[]): Promise<z.input<typeof adminOrderRow>[]> {
  const riders = await Rider.find({ id: { $in: orders.flatMap((o) => o.riderId ?? []) } });
  const [people, shops] = await Promise.all([
    Account.find({ id: { $in: [...orders.map((o) => o.customerId), ...riders.map((r) => r.accountId)] } }),
    Business.find({ id: { $in: orders.map((o) => o.businessId) } }).select('name'),
  ]);
  const name = (id: string | undefined) => people.find((p) => id && p.id === id)?.name;
  return orders.map((o) => {
    const rider = riders.find((r) => o.riderId === r.id);
    return {
      id: String(o.id),
      number: o.number,
      placedAt: o.createdAt.toISOString(),
      customer: name(o.customerId) || 'Customer',
      estate: o.address?.estate ?? 'Pickup',
      business: shops.find((b) => b.id === o.businessId)?.name ?? '',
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
      forOther: Boolean(o.recipient),
      gift: o.recipient?.gift ?? false,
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

  // ---- Live ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/live',
    summary: 'Riders on delivery right now',
    use: adminSignedIn,
    response: adminLive,
    handler: async (_input, req) => {
      if (!can(req, 'riders')) await checkSection(req, 'orders');
      await needPower(req, 'locate');
      // Once a quarter of an hour is enough to know who was watching.
      const { user } = adminOf(req);
      if ((await count(`watching:${countryNow()}:${user.id}`, 900)).used === 1)
        await record(req, 'Looked at where riders are', 'Live map', undefined, {
          subject: ['system', 'live-map'],
          sensitive: true,
        });
      const jobs = await Job.find({ status: { $in: ['accepted', 'picked_up'] } })
        .sort({ acceptedAt: -1 })
        .limit(60);
      const [riders, free, offered] = await Promise.all([
        Rider.find({ id: { $in: jobs.flatMap((j) => j.riderId ?? []) } }),
        Rider.find({ status: 'online', suspended: false }).limit(200),
        Job.find({ status: 'offered', review: false }).sort({ createdAt: 1 }).limit(60),
      ]);
      const [undelivered, centre] = await Promise.all([
        Order.find({ ...REAL_ORDER, failReason: { $exists: true }, updatedAt: { $gte: dayStart() } })
          .sort({ updatedAt: -1 })
          .limit(40),
        centres(),
      ]);
      const [people, shops, orders] = await Promise.all([
        Account.find({ id: { $in: [...riders, ...free].map((r) => r.accountId) } }).select('name'),
        Business.find({ id: { $in: [...jobs, ...offered].map((j) => j.businessId) } }),
        Order.find({ id: { $in: [...jobs, ...offered].flatMap((j) => j.drops.map((d) => d.orderId)) } }),
      ]);
      const nameOf = (r: { accountId: string }) => people.find((p) => p.id === r.accountId)?.name ?? 'Rider';
      return {
        free: free.map((r) => {
          const fresh = r.lastSeenAt && Date.now() - r.lastSeenAt.getTime() < TOO_OLD;
          return {
            riderId: r.id,
            rider: nameOf(r),
            vehicle: r.vehicle,
            lng: (fresh ? r.lastLocation?.coordinates[0] : null) ?? null,
            lat: (fresh ? r.lastLocation?.coordinates[1] : null) ?? null,
            seenAt: r.lastSeenAt?.toISOString() ?? null,
          };
        }),
        failed: undelivered.map((x) => {
          const [lng, lat] = dropOf(x, centre);
          return {
            orderId: x.id,
            order: x.number,
            why: x.failReason!.replaceAll('_', ' '),
            at: x.updatedAt.toISOString(),
            lng: lng!,
            lat: lat!,
          };
        }),
        waiting: offered.flatMap((j) =>
          j.drops.flatMap((d) => {
            const order = orders.find((o) => o.id === d.orderId);
            const shop = shops.find((x) => x.id === j.businessId);
            return order
              ? [
                  {
                    orderId: order.id,
                    order: order.number,
                    business: shop?.name ?? '',
                    to: d.estate,
                    lng: shop?.location?.coordinates[0] ?? null,
                    lat: shop?.location?.coordinates[1] ?? null,
                    since: j.createdAt.toISOString(),
                  },
                ]
              : [];
          }),
        ),
        deliveries: await Promise.all(
          jobs.flatMap((j) => {
            const drop = j.drops.find((d) => d.status === 'waiting');
            const order = orders.find((o) => drop?.orderId === o.id);
            const rider = riders.find((r) => j.riderId === r.id);
            if (!drop || !order || !rider) return [];
            return [
              trackingOf(order).then((tracking) => ({
                jobId: String(j.id),
                riderId: String(rider.id),
                order: order.number,
                rider: nameOf(rider),
                route: `${shops.find((b) => b.id === j.businessId)?.name ?? ''} → ${drop.estate}`,
                dueAt: dueAt(order).toISOString(),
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
        today: VIEWS.today(),
        pending: VIEWS.pending(),
        progress: { status: { $nin: ['delivered', 'cancelled', 'rejected'] } },
        kitchen: VIEWS.kitchen(),
        unassigned: VIEWS.unassigned(),
        late: VIEWS.late(),
        // In the app but not paid for yet, so the shop hasn't seen it.
        unpaid: {
          status: 'pending',
          paymentMethod: { $ne: 'cash' },
          paymentStatus: { $in: ['unpaid', 'processing', 'failed'] },
        },
        paid: { paymentStatus: 'paid' },
        accepted: { status: 'accepted' },
        preparing: { status: 'preparing' },
        ready: { status: 'ready' },
        assigned: { status: 'rider_assigned' },
        on_the_way: { status: { $in: ['picked_up', 'on_the_way'] } },
        delivered: { status: 'delivered' },
        // Nothing is left to do: delivered, and any money going back has gone.
        completed: {
          status: 'delivered',
          paymentStatus: 'paid',
          $sql: sql`not exists (select 1 from ${t.refunds} where ${t.refunds.orderId} = ${t.orders.id} and ${t.refunds.status} in ('requested', 'approved'))`,
        },
        cancelled: { status: { $in: ['cancelled', 'rejected'] } },
        failed: { failReason: { $exists: true } },
        disputed: {
          $sql: sql`(exists (select 1 from ${t.tickets} where ${t.tickets.orderId} = ${t.orders.id} and ${t.tickets.kind} = 'dispute' and ${t.tickets.status} = 'open')
            or exists (select 1 from ${t.cases} where ${t.cases.orderId} = ${t.orders.id} and ${t.cases.status} <> 'closed'))`,
        },
        problem: {
          $or: [
            { $sql: sql`not ${t.orders.flags} <@ ${sql.param(MARGIN_FLAGS)}::text[]` },
            { failReason: { $exists: true } },
          ],
        },
        for_others: { 'recipient.version': { $exists: true } },
        gifts: { 'recipient.gift': true },
        recipient_problem: { flags: { $in: RECIPIENT_REPORTS.map(flagOf) } },
        below_cost: { flags: 'rider_pay_over_fee' },
      };
      let search: object = {};
      if (query.q) {
        const [people, shops] = await Promise.all([
          Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] })
            .limit(200)
            .distinct('id'),
          Business.find({ name: like(query.q) }).distinct('id'),
        ]);
        search = {
          $and: [
            {
              $or: [
                { number: like(query.q) },
                { 'recipient.name': like(query.q) },
                { 'recipient.phone': phoneLike(query.q) },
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
        Order.count(match),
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
      const [[row], payments, customer, refunds, tickets, cases, job, notices, changes, risks] =
        await Promise.all([
          orderRows([o]),
          Payment.find({ orderId: o.id }).sort({ createdAt: 1 }),
          Account.findById(o.customerId),
          Refund.find({ orderId: o.id }).sort({ createdAt: 1 }),
          Ticket.find({ orderId: o.id, ...ticketsOf(req) }).sort({ createdAt: 1 }),
          Case.find({ orderId: o.id }).sort({ createdAt: 1 }),
          Job.findOne({ 'drops.orderId': o.id }).sort({ createdAt: -1 }),
          RecipientNotice.find({ orderId: o.id }).sort({ at: 1 }),
          OrderChange.find({ orderId: o.id }).sort({ at: 1 }),
          RiskEvent.find({ orderId: o.id }).sort({ at: 1 }),
        ]);
      const to = o.recipient;
      return {
        ...row!,
        customerPhone: customer && !customer.deletion ? maskPhone(customer.phone) : null,
        customerId: o.customerId,
        businessId: o.businessId,
        riderId: o.riderId ?? null,
        declinedBy: job?.declinedBy.length ?? 0,
        address: o.address ? [o.address.estate, o.address.city].filter(Boolean).join(', ') : null,
        surge: o.surge,
        code: o.code ?? null,
        refunds: refunds.map((r) => ({
          id: r.id,
          amount: r.amount,
          reason: r.reason,
          status: r.status,
          at: r.createdAt.toISOString(),
        })),
        tickets: tickets.map((x) => ({
          id: x.id,
          kind: x.kind,
          message: x.message,
          status: x.status,
          at: x.createdAt.toISOString(),
        })),
        cases: cases.map((c) => ({ id: c.id, number: c.number, title: c.title, status: c.status })),
        items: o.items.map((i) => ({
          name: [i.name, i.variant, ...i.addons.map((a) => a.label)].filter(Boolean).join(' · '),
          qty: i.qty,
          unitPrice: i.unitPrice,
          madeToOrder: i.madeToOrder ?? false,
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
        eta: isClosed(o.status)
          ? null
          : {
              dueAt: dueAt(o).toISOString(),
              late: new Date() > dueAt(o),
              minutes: (await trackingOf(o)).etaMinutes,
            },
        history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
        payments: payments.map((p) => ({
          id: String(p.id),
          receipt: p.mpesaReceipt ?? null,
          amount: p.amount,
          status: p.status,
          at: p.createdAt.toISOString(),
        })),
        idAge: o.idAge ?? null,
        proofPhoto: Boolean(o.proofPhotoKey),
        // The server refuses to finish an order with neither, whoever delivers it.
        provedBy: o.status !== 'delivered' ? null : o.proofPhotoKey ? ('photo' as const) : ('pin' as const),
        recipient: to
          ? {
              name: to.name ?? 'Removed',
              phone: to.phone ? maskPhone(to.phone) : 'Removed',
              gift: to.gift ?? false,
              showSender: to.showSender ?? true,
              hasMessage: Boolean(to.message),
              canCorrect: Boolean(to.name) && !isClosed(o.status) && may(req, 'dispatch'),
              notices: notices.map((n) => ({ kind: n.kind, sent: n.sent, at: n.at.toISOString() })),
              changes: changes.map((c) => ({
                at: c.at.toISOString(),
                by: c.byKind === 'staff' ? c.by : 'The buyer',
                verified: c.verified,
                changed: c.changed,
                reason: c.reason ?? null,
              })),
              risks: risks.map((r) => ({
                kind: r.kind,
                at: r.at.toISOString(),
                reviewed: Boolean(r.outcome),
              })),
            }
          : null,
        canCancel: !isClosed(o.status),
        canUnassign: o.status === 'rider_assigned' && may(req, 'dispatch'),
      };
    },
  });
  api.route({
    ...orders,
    method: 'post',
    path: '/v1/admin/orders/:id/photo',
    kind: 'view',
    summary: 'A short-lived link to the delivery photo',
    params: id,
    response: linkResponse,
    handler: async ({ params }, req) => {
      const order = await Order.findById(params.id);
      if (!order?.proofPhotoKey) throw notFound('There’s no photo for this order.');
      await record(req, 'Viewed a delivery photo', order.number, undefined, {
        subject: ['order', order.id],
        sensitive: true,
      });
      return { url: await deps.storage.getUrl(order.proofPhotoKey) };
    },
  });
  api.route({
    ...orders,
    method: 'post',
    path: '/v1/admin/orders/:id/address',
    summary: 'Correct how to find the recipient’s door, at any time before it is delivered',
    params: id,
    body: correctAddressBody,
    response: okResponse,
    handler: async ({ params, body: { reason, ...lines } }, req) => {
      await needPower(req, 'dispatch');
      const order = await Order.findById(params.id);
      if (!order?.recipient?.name || !order.address) throw notFound('Order not found.');
      const changed = Object.entries(lines)
        .filter(([k, v]) => v !== (order.address![k as keyof typeof lines] ?? ''))
        .map(([k]) => k);
      if (!changed.length) return { ok: true as const };
      const what = changed.join(', ');
      await act(
        req,
        'Corrected a recipient’s address',
        `${order.number}: ${what}`,
        async (session) => {
          const { matchedCount } = await Order.updateOne(
            { id: order.id, status: { $nin: CLOSED_ORDER_STATUSES } },
            { $set: Object.fromEntries(Object.entries(lines).map(([k, v]) => [`address.${k}`, v])) },
            { session },
          );
          if (!matchedCount) throw new ApiError(409, 'ORDER_OVER', 'This order is over.');
          await OrderChange.create(
            {
              orderId: order.id,
              by: adminOf(req).user.name,
              byKind: 'staff',
              verified: 'staff',
              changed: what,
              before: { address: what },
              after: { address: what },
              reason,
            },
            { session },
          );
        },
        { subject: ['order', order.id], reason, after: { changed } },
      );
      const rider = order.riderId ? await Rider.findById(order.riderId) : null;
      deps.background(
        (async () => {
          await notify(
            deps,
            [order.customerId],
            {
              title: 'Delivery details changed',
              body: `KIOSK corrected how to find the address on order ${order.number}. If you didn’t ask for this, call support.`,
              path: `/customer/track/${order.id}`,
            },
            { to: 'customer', sms: true },
          );
          if (rider)
            await notify(
              deps,
              [rider.accountId],
              {
                title: 'Address corrected',
                body: `KIOSK corrected how to find order ${order.number}. Look at the job again.`,
                path: '/rider/jobs',
              },
              { to: 'rider', sms: false },
            );
        })(),
        'Corrected address',
      );
      return { ok: true as const };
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
      const rider = order.riderId ? await Rider.findById(order.riderId) : null;
      const job = await act(
        req,
        `Took a job off a rider: ${body.reason}`,
        order.number,
        (session) => takeBackJob(order.id, session),
        {
          subject: ['order', order.id],
          reason: body.reason,
          before: { status: order.status, riderId: order.riderId },
          after: { status: 'ready', riderId: null },
        },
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
      await act(
        req,
        `Cancelled an order: ${body.reason}`,
        order.number,
        async (session) => {
          await closeOrder(
            { id: params.id },
            ['pending', 'accepted', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way'],
            'cancelled',
            adminOf(req).user.id,
            body.reason,
            session,
          );
          await dropCancelled(order.id, session);
        },
        {
          subject: ['order', order.id],
          reason: body.reason,
          before: { status: order.status },
          after: { status: 'cancelled' },
        },
      );
      orderChanged(deps, order.id);
      return { ok: true as const };
    },
  });

  // ---- Zones ----
  const zones = { ...common, use: requireSection('zones') } as const;
  const zoneList = async (): Promise<z.input<typeof adminZones>> => {
    const [list, online, recent, times, { mode, zoneFees }, margins] = await Promise.all([
      Zone.find(),
      Rider.totals<{ id: string; n: number }>(
        { id: sql`${t.riders.estate}`, n: sql`count(*)` },
        { status: { $ne: 'offline' } },
        sql`group by 1`,
      ),
      Order.totals<{ id: string; n: number }>(
        { id: sql`${t.orders['address.estate']}`, n: sql`count(*)` },
        { ...REAL_ORDER, createdAt: { $gte: new Date(Date.now() - 3_600_000) } },
        sql`group by 1`,
      ),
      Order.totals<{ id: string; minutes: number }>(
        {
          id: sql`${t.orders['address.estate']}`,
          minutes: sql`extract(epoch from avg(${t.orders.deliveredAt} - ${t.orders.createdAt})) / 60`,
        },
        { ...REAL_ORDER, status: 'delivered', deliveredAt: { $gte: dayStart(6) } },
        sql`group by 1`,
      ),
      configAt('delivery'),
      marginNow(),
    ]);
    return {
      refused: margins.refused,
      feesUsed: mode === 'zone',
      zones: list.map((zone) => {
        const { estate, city, region } = zone;
        const minutes = times.find((t) => t.id === estate)?.minutes;
        return {
          id: String(zone.id),
          estate,
          city,
          region,
          ridersOnline: online.find((r) => r.id === estate)?.n ?? 0,
          ordersLastHour: recent.find((r) => r.id === estate)?.n ?? 0,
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
        Zone.updateOne({ id: zone.id }, { $set: body }, { session }),
      );
      return zoneList();
    },
  });

  countryRoutes(api, deps, zoneList);

  // ---- Businesses ----
  const businesses = { ...common, use: requireSection('businesses') } as const;
  const owners = async (ids: string[]) => {
    const grants = await RoleGrant.find({ businessId: { $in: ids }, role: 'business', staffRole: 'owner' });
    const people = await Account.find({ id: { $in: grants.map((g) => g.accountId) } });
    return (businessId: string) => {
      const grant = grants.find((g) => g.businessId === businessId);
      return people.find((p) => grant?.accountId === p.id);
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
      const kinds = (await categoryRows()).map((c) => c.key);
      const opening = await configAt('opening');
      const match = {
        ...REAL_ORDER,
        ...(['active', 'pending', 'suspended'].includes(query.view) && {
          status: query.view as 'active' | 'pending' | 'suspended',
        }),
        ...(kinds.includes(query.view) && { category: query.view }),
        ...(query.view === 'open' && { id: { $in: await openShops() } }),
        ...(query.view === 'closed' && { status: 'active' as const, id: { $nin: await openShops() } }),
        ...(query.view === 'long_paused' && { $sql: longPaused(opening.longPauseDays) }),
        // Open for customers with nobody answering: a sign that its hours are wrong, for a person to check.
        ...(query.view === 'not_answering' && {
          id: { $in: await openShops() },
          $sql: sql`${unanswered()} >= ${opening.missedOrders}`,
        }),
        ...(query.view === 'selling' && { $sql: SOLD_LATELY() }),
        ...(query.view === 'new' && { createdAt: { $gte: dayStart(29) } }),
        ...(query.view === 'branches' && { parentId: { $exists: true } }),
        ...(query.view === 'issues' && { $sql: HAS_ISSUE }),
        ...(query.q && { name: like(query.q) }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, active, rules] = await Promise.all([
        Business.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Business.count(match),
        Business.count({ ...REAL_ORDER, status: 'active' }),
        CommissionRule.find({ effectiveFrom: { $lte: new Date() } }),
      ]);
      const [ownerOf, counts] = await Promise.all([
        owners(rows.map((b) => b.id)),
        Order.totals<{ id: string; n: number }>(
          { id: sql`${t.orders.businessId}`, n: sql`count(*)` },
          { businessId: { $in: rows.map((b) => b.id) }, createdAt: { $gte: dayStart(29) } },
          sql`group by 1`,
        ),
      ]);
      return {
        rows: rows.map((b) => ({
          id: String(b.id),
          name: b.name,
          owner: ownerOf(b.id)?.name ?? '',
          category: b.category,
          estate: b.estate,
          rating: b.rating ?? null,
          orders30: counts.find((c) => c.id === b.id)?.n ?? 0,
          commissionPct: pickRate(rules, b, new Date()).pct,
          status: b.status,
          opening: availabilityOf(b, opening),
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
        owners([b.id]),
        commissionFor(b),
        CommissionRule.find({ businessId: b.id }).sort({ effectiveFrom: -1 }),
        Order.count({ businessId: b.id, createdAt: { $gte: dayStart(29) } }),
        Subscription.findOne({ businessId: b.id }),
        can(req, 'finance') ? balance('business_payable', { businessId: b.id, ...REAL }) : null,
      ]);
      const [opening, changes, missed] = await Promise.all([
        configAt('opening'),
        ShopHourChange.find({ businessId: b.id }).sort({ at: -1 }).limit(30),
        rows<{ n: number }>(
          sql`select ${unanswered()} as n from ${t.businesses} where ${t.businesses.id} = ${b.id}`,
        ),
      ]);
      const people = await Account.find({
        id: { $in: changes.flatMap((c) => (c.byKind === 'business' ? c.by : [])) },
      });
      const owner = ownerOf(b.id);
      const checks = can(req, 'approvals') || can(req, 'payouts');
      return {
        id: String(b.id),
        name: b.name,
        owner: owner?.name ?? '',
        ownerPhone: maskPhone(owner?.phone),
        category: b.category,
        estate: b.estate,
        rating: b.rating ?? null,
        orders30,
        commissionPct: rate.pct,
        status: b.status,
        branchOf: b.parentId ? ((await Business.findById(b.parentId))?.name ?? null) : null,
        landmark: b.landmark,
        hours: hoursForShop(b, opening),
        missed: missed[0]?.n ?? 0,
        hourChanges: changes.map((c) => ({
          at: c.at.toISOString(),
          kind: c.kind,
          by:
            c.byKind === 'staff' ? `KIOSK: ${c.by}` : (people.find((p) => p.id === c.by)?.name ?? 'The shop'),
          before: c.before,
          after: c.after,
        })),
        phone: b.phone ?? null,
        // In full for whoever checks the papers or pays the shop.
        till: `${b.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${checks ? b.till : maskCode(b.till)}`,
        kraPin: checks ? b.kraPin : maskCode(b.kraPin),
        documents: documentsOf(b.documents),
        rules: rules.map((r) => toRule(r, b.name, rules)),
        owed,
        payoutHold: b.payoutHold,
        plan: plan?.plan ?? 'free',
      };
    },
  });
  const tellOwner = async (businessId: string, title: string, body: string) => {
    const owner = (await owners([businessId]))(businessId);
    if (owner)
      deps.background(notify(deps, [owner.id], { title, body }, { to: 'business', sms: true }), title);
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
      if (body.status !== 'suspended' && business.licenceStop)
        throw new ApiError(
          409,
          'NO_LICENCE',
          'This shop is paused because its licence isn’t in date. It opens again when a new one is approved.',
        );
      await act(
        req,
        `${body.status === 'suspended' ? 'Suspended' : 'Reinstated'} a business: ${body.reason}`,
        business.name,
        async (session) => {
          const done = await Business.updateOne(
            // Paused for its licence as well as for something else: a new licence alone won't bring it back.
            {
              id: business.id,
              ...(from === 'active' ? { $or: [{ status: from }, { licenceStop: true }] } : { status: from }),
            },
            {
              $set: {
                status: body.status,
                licenceStop: false,
                ...(body.status === 'suspended' && { open: false }),
              },
            },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'NO_CHANGE', `This business isn’t ${from}.`);
        },
        {
          subject: ['business', business.id],
          reason: body.reason,
          before: { status: from },
          after: { status: body.status },
        },
      );
      await tellOwner(
        business.id,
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
            { id: business.id },
            { $set: { till: body.till, tillKind: body.tillKind } },
            { session },
          ),
        {
          subject: ['business', business.id],
          reason: body.reason,
          before: { till: `${business.tillKind} ${business.till}` },
          after: { till: `${body.tillKind} ${body.till}` },
        },
      );
      // If this wasn't the owner's doing, they need to know straight away.
      await tellOwner(
        business.id,
        'Payout number changed',
        `Payouts for ${business.name} now go to ${body.tillKind} ${body.till}. Not you? Contact KIOSK support now.`,
      );
      return { ok: true as const };
    },
  });

  api.route({
    ...businesses,
    method: 'post',
    path: '/v1/admin/businesses/:id/timezone',
    summary: 'Set the time zone a shop’s hours are in',
    params: id,
    body: timezoneBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'suspend');
      const business = await Business.findById(params.id);
      if (!business) throw notFound('Business not found.');
      await act(
        req,
        `Changed a shop’s time zone from ${zoneOf(business)} to ${body.timezone}: ${body.reason}`,
        business.name,
        (session) =>
          setTimezone(business.id, body.timezone, { by: adminOf(req).user.email, byKind: 'staff' }, session),
        {
          subject: ['business', business.id],
          reason: body.reason,
          before: { timezone: zoneOf(business) },
          after: { timezone: body.timezone },
        },
      );
      return { ok: true as const };
    },
  });

  // ---- Documents: only the people who verify that kind of applicant ----
  const docParams = z.object({ kind: z.enum(['business', 'rider']), id: objectId });
  const docs = { ...common, use: adminSignedIn, params: docParams } as const;
  // Looking needs the same as changing: a role that only views never gets someone's ID.
  const checkDocs = (req: Request, kind: 'business' | 'rider') =>
    checkSection(req, kind === 'business' ? 'approvals' : 'riders');
  api.route({
    ...docs,
    method: 'post',
    path: '/v1/admin/documents/:kind/:id/link',
    kind: 'view',
    summary: 'A link to one private document that stops working after five minutes',
    body: documentLinkBody,
    response: linkResponse,
    handler: async ({ params, body }, req) => {
      await checkDocs(req, params.kind);
      const holder = await holderOf(params.kind, params.id);
      const found = holder?.documents.find((d) => d.type === body.type);
      if (!found) throw notFound('That document hasn’t been sent.');
      await record(req, `Viewed a ${body.type.replace('_', ' ')}`, `${params.kind} ${params.id}`, undefined, {
        subject: [params.kind, params.id],
        sensitive: true,
      });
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
          await saveDocuments(holder, session);
        },
        { subject: [params.kind, params.id], after: { type: body.type, expiresOn: body.expiresOn } },
      );
      return { ok: true as const };
    },
  });

  // ---- Riders ----
  const riders = { ...common, use: requireSection('riders') } as const;
  type RiderDoc = DocOf<typeof Rider>;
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
    id: String(r.id),
    name: person?.name ?? '',
    phone: maskPhone(person?.phone),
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
  const earnedOn = (riderId: string) => sumOf({ type: 'rider_earning', riderId, at: { $gte: dayStart() } });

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
        working: { status: { $ne: 'offline' }, suspended: false },
        on_delivery: { status: 'on_delivery' },
        offline: { status: 'offline' },
        suspended: { suspended: true },
        documents: {
          $sql: sql`exists (select 1 from jsonb_array_elements(${t.riders.documents}) as d
            where (d ->> 'expiresAt')::timestamptz < ${new Date(Date.now() + 30 * DAY).toISOString()}::timestamptz)`,
        },
        cash: { cashInHand: { $gt: 0 } },
      };
      const approved = await RoleGrant.find({ role: 'rider', status: 'approved' }).distinct('riderId');
      const people = query.q
        ? await Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }).distinct('id')
        : [];
      const match = {
        id: { $in: approved },
        ...views[query.view],
        ...(query.q && { $or: [{ accountId: { $in: people } }, { plate: like(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total, online, applications] = await Promise.all([
        Rider.find(match).sort({ status: -1, id: 1 }).skip(skip).limit(limit),
        Rider.count(match),
        Rider.count({ status: { $ne: 'offline' } }),
        RoleGrant.count({ role: 'rider', status: 'pending' }),
      ]);
      const accounts = await Account.find({ id: { $in: rows.map((r) => r.accountId) } });
      return {
        rows: await Promise.all(
          rows.map(async (r) =>
            riderRow(
              r,
              accounts.find((a) => a.id === r.accountId),
              await earnedOn(r.id),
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
        earnedOn(r.id),
        Job.find({ riderId: r.id }).sort({ createdAt: -1 }).limit(10),
        can(req, 'finance') ? balance('rider_payable', { riderId: r.id, ...REAL }) : null,
      ]);
      return {
        ...riderRow(r, person ?? undefined, today),
        documentList: documentsOf(r.documents),
        owed,
        payoutHold: r.payoutHold,
        drops: r.drops,
        onTimePct: r.drops ? Math.round((1 - r.lateDrops / r.drops) * 100) : (r.onTimePct ?? null),
        recent: jobs.map((j) => ({
          id: String(j.id),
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
          await Rider.updateOne({ id: rider.id }, { $set: { suspended: body.suspended } }, { session });
          // Someone mid-delivery finishes it; they just can't take another.
          if (body.suspended)
            await Rider.updateOne(
              { id: rider.id, status: 'online' },
              { $set: { status: 'offline' }, $unset: { lastLocation: 1, lastSeenAt: 1 } },
              { session },
            );
        },
        {
          subject: ['rider', rider.id],
          reason: body.reason,
          before: { suspended: rider.suspended },
          after: { suspended: body.suspended },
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
            await lockPayee(rider.id, session);
            await moveRiderCash(rider.id, -body.amount, session);
            await post(
              [
                {
                  key: `cash-office:${body.key}`,
                  type: 'cash_handed_in',
                  debit: 'bank',
                  credit: 'rider_cash',
                  amount: body.amount,
                  riderId: rider.id,
                  reference: body.note || 'Handed in at the office',
                },
              ],
              adminOf(req).user.email,
              session,
            );
          },
        );
      } catch (err) {
        if (isDuplicate(err)) throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
        throw err;
      }
      return { ok: true as const };
    },
  });

  // ---- Customers ----
  const customers = { ...common, use: requireSection('customers') } as const;
  const customerRows = async (people: DocOf<typeof Account>[]) => {
    const ids = people.map((p) => p.id);
    const [last, sums, addresses, failed] = await Promise.all([
      lastContacts(ids),
      Order.totals<{ id: string; n: number; spent: number; bad: number }>(
        {
          id: sql`${t.orders.customerId}`,
          n: sql`count(*)`,
          spent: addUp(t.orders.total, sql`${t.orders.status} = 'delivered'`),
          bad: sql`count(${t.orders.failReason})`,
        },
        { customerId: { $in: ids } },
        sql`group by 1`,
      ),
      Address.find({ accountId: { $in: ids } }).sort({ createdAt: 1 }),
      rows<{ id: string; n: number }>(sql`
        select ${t.orders.customerId} as id, count(*) as n
        from ${t.payments} join ${t.orders} on ${t.orders.id} = ${t.payments.orderId}
        where ${Payment.where({ status: 'failed', createdAt: { $gte: dayStart(29) } })}
          and ${Order.where({ customerId: { $in: ids } })}
        group by 1`),
    ]);
    return people.map((p) => {
      const s = sums.find((x) => x.id === p.id);
      const contact = last.get(p.id);
      const failures = failed.find((x) => x.id === p.id)?.n ?? 0;
      return {
        id: String(p.id),
        name: p.name || 'Hasn’t given a name',
        phone: maskPhone(p.phone),
        estate: addresses.find((a) => a.accountId === p.id)?.estate ?? '–',
        orders: s?.n ?? 0,
        spent: s?.spent ?? 0,
        joinedAt: p.createdAt.toISOString(),
        contacted: contact ? { at: contact.at.toISOString(), outcome: contact.outcome } : null,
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
        only = { id: { $in: await Order.find({ failReason: { $exists: true } }).distinct('customerId') } };
      if (query.view === 'frequent') {
        const many = await Order.totals<{ id: string }>(
          { id: sql`${t.orders.customerId}` },
          { ...REAL_ORDER, createdAt: { $gte: dayStart(29) } },
          sql`group by 1 having count(*) >= 4`,
        );
        only = { id: { $in: many.map((m) => m.id) } };
      }
      if (query.view === 'never') only = NEVER_ORDERED;
      if (query.view === 'active') only = activeCustomer();
      const match = {
        deletion: { $exists: false },
        ...only,
        ...(query.q && { $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [people, total] = await Promise.all([
        // Longest without an order first.
        Account.find(match)
          .sort({ createdAt: query.view === 'never' ? 1 : -1 })
          .skip(skip)
          .limit(limit),
        Account.count(match),
      ]);
      return { rows: await customerRows(people), total, page: query.page, pageSize: PAGE };
    },
  });
  const giveCredit = twoPeople(
    deps,
    'credit',
    z.object({ id: objectId, body: creditBody }),
    async (req, { id: accountId, body }) => {
      const key = `goodwill:${body.key}`;
      try {
        await act(
          req,
          `Gave ${formatMoney(body.amount)} credit: ${body.reason}`,
          accountId,
          async (session) => {
            await moveCredit(accountId, body.amount, 'goodwill', key, session);
            await post(
              [
                {
                  key,
                  type: 'refund',
                  debit: 'refund_loss',
                  credit: 'customer_credit',
                  amount: body.amount,
                  accountId,
                  reference: 'Goodwill credit',
                },
              ],
              adminOf(req).user.email,
              session,
            );
          },
          { subject: ['customer', accountId], reason: body.reason, after: { credit: body.amount } },
        );
      } catch (err) {
        if (isDuplicate(err)) throw new ApiError(409, 'ALREADY_RECORDED', 'This has already been recorded.');
        throw err;
      }
    },
  );
  api.route({
    ...customers,
    method: 'post',
    path: '/v1/admin/customers/:id/credit',
    summary: 'Give KIOSK credit as an apology. KIOSK pays for it. A large one needs a second person.',
    params: id,
    body: creditBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'refunds');
      const person = await Account.findOne({ id: params.id, deletion: { $exists: false } });
      if (!person) throw notFound('Customer not found.');
      return giveCredit(
        req,
        body.amount > (await configAt('approvals')).refundOver,
        { id: person.id, body },
        {
          title: `Credit for ${person.name || 'a customer'}`,
          amount: body.amount,
          subject: ['customer', person.id],
          reason: body.reason,
        },
      );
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
      const shopsIn = (category: string) =>
        sql`select ${t.businesses.id} from ${t.businesses} where ${t.businesses.category} = ${category}`;
      const usual = await rows<{ category: string; middle: number }>(sql`
        select ${t.businesses.category} as category, percentile_cont(0.5) within group (order by ${t.products.price})::float8 as middle
        from ${t.products} join ${t.businesses} on ${t.businesses.id} = ${t.products.businessId}
        where ${Business.where({ review: false })} group by 1 having count(*) >= 8`);
      const unmarked = [
        { name: ALCOHOL, 'flags.ageRestricted': { $ne: true }, 'flags.ageCleared': { $ne: true } },
        { name: MEDICINE, 'flags.prescription': { $ne: true } },
      ];
      const views: Record<string, object> = {
        flagged: { $or: [{ reports: { $gt: 0 } }, ...unmarked] },
        prescription: { 'flags.prescription': true },
        age: { 'flags.ageRestricted': true },
        hidden: { blocked: true },
        odd: usual.length
          ? {
              $or: usual.map((u) => ({
                $and: [
                  { $sql: sql`${t.products.businessId} in (${shopsIn(u.category)})` },
                  {
                    $or: [
                      { price: { $gt: Math.floor(u.middle * ODD) } },
                      { price: { $lt: Math.ceil(u.middle / ODD) } },
                    ],
                  },
                ],
              })),
            }
          : { id: { $in: [] } },
      };
      const match = {
        $and: [views[query.view] ?? {}, query.q ? { $or: [{ name: like(query.q) }, { id: query.q }] } : {}],
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        Product.find(match).sort({ reports: -1, name: 1 }).skip(skip).limit(limit),
        Product.count(match),
      ]);
      const [shops, reports] = await Promise.all([
        Business.find({ id: { $in: found.map((p) => p.businessId) } }).select('name category'),
        ProductReport.find({ productId: { $in: found.map((p) => p.id) } }).sort({ createdAt: -1 }),
      ]);
      const REASONS: Record<string, string> = {
        wrong_price: 'Price looks wrong',
        wrong_photo: 'Photo mismatch',
        not_allowed: 'Shouldn’t be sold',
        other: 'Something else',
      };
      const odd = (p: (typeof found)[number]) => {
        const kind = shops.find((b) => b.id === p.businessId)?.category;
        const middle = usual.find((u) => u.category === kind)?.middle;
        if (!middle || (p.price <= middle * ODD && p.price >= middle / ODD)) return '';
        const times = Math.round(p.price > middle ? p.price / middle : middle / p.price);
        return `Is the price right? ${times}× ${p.price > middle ? 'above' : 'below'} the middle price for ${kind!.replaceAll('_', ' ')}`;
      };
      return {
        rows: found.map((p) => ({
          id: String(p.id),
          name: p.name,
          photo: p.images.length > 0,
          business: shops.find((b) => b.id === p.businessId)?.name ?? '',
          price: p.price,
          reason: p.reports
            ? (REASONS[reports.find((r) => r.productId === p.id)?.reason ?? ''] ?? 'Reported')
            : ALCOHOL.test(p.name) && !p.flags?.ageRestricted && !p.flags?.ageCleared
              ? 'Looks age restricted'
              : MEDICINE.test(p.name) && !p.flags?.prescription
                ? 'Looks prescription only'
                : odd(p),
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
        age: ['Marked a listing 18+', { 'flags.ageRestricted': true, 'flags.ageCleared': false, reports: 0 }],
        age_clear: [
          'Said a listing has no minimum age',
          { 'flags.ageRestricted': false, 'flags.ageCleared': true, reports: 0 },
        ],
        dismiss: ['Dismissed reports on a listing', { reports: 0 }],
        photo: ['Took down a listing’s photo', { images: [] }],
      }[body.action] as [string, object];
      if (body.action === 'age_clear') await needPower(req, 'licences');
      const product = await Product.findById(params.id);
      if (!product) throw notFound('Product not found.');
      await act(
        req,
        label,
        product.name,
        (session) => Product.updateOne({ id: product.id }, { $set: set }, { session }),
        {
          subject: ['product', product.id],
          reason: body.reason,
          before: {
            blocked: product.blocked,
            reports: product.reports,
            flags: product.flags,
            ...(body.action === 'photo' && { images: product.images }),
          },
          after: set,
        },
      );
      if (body.action === 'photo')
        await tellOwner(
          product.businessId,
          'We took down a photo',
          `The photo of ${product.name} can’t be shown: ${body.reason}. Your price and stock are as they were. You can add another photo.`,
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
      Referral.count({ status: 'waiting' }),
      Referral.count({ status: 'rewarded' }),
      sumOf({ type: 'referral_reward' }),
    ]);
    const [shops, people] = await Promise.all([
      Business.find({ id: { $in: campaigns.map((c) => c.businessId) } }).select('name'),
      Account.find({ id: { $in: held.flatMap((r) => [r.referrerId, r.friendId]) } }).select('name'),
    ]);
    const name = (x: string) => people.find((p) => p.id === x)?.name || 'Customer';
    return {
      promotions: codes.map((p) => {
        const used = p.budget ? p.spent / p.budget : 0;
        return {
          id: String(p.id),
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
        id: String(c.id),
        business: shops.find((b) => b.id === c.businessId)?.name ?? '',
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
          id: String(r.id),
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
  const startPromotion = twoPeople(
    deps,
    'promotion',
    newPromotionBody,
    async (req, { maxDiscount, perCustomer, maxUses, startsAt, endsAt, ...rest }) => {
      if (await Promotion.exists({ code: rest.code, active: true }))
        throw new ApiError(409, 'CODE_TAKEN', 'That code is already in use.');
      await act(
        req,
        `Started a promotion with a budget of ${formatMoney(rest.budget)}`,
        rest.code,
        (session) =>
          Promotion.create(
            {
              ...rest,
              startsAt: new Date(startsAt),
              endsAt: new Date(endsAt),
              ...(maxDiscount && { maxDiscount }),
              ...(perCustomer && { perCustomer }),
              ...(maxUses && { maxUses }),
            },
            { session },
          ),
        { subject: ['promotion', rest.code], after: rest },
      );
    },
  );
  api.route({
    ...promotions,
    method: 'post',
    path: '/v1/admin/promotions',
    summary: 'Start a code that KIOSK pays for, with a budget it can’t pass',
    status: 201,
    body: newPromotionBody,
    response: promotionStarted,
    handler: async ({ body }, req) => {
      const limits = await configAt('promotions');
      if (body.type === 'percent' && body.value > limits.maxPercent)
        throw new ApiError(400, 'TOO_BIG', `Offers can be up to ${limits.maxPercent}% off.`);
      if (Date.parse(body.endsAt) - Date.parse(body.startsAt) > limits.maxDaysLong * DAY)
        throw new ApiError(400, 'TOO_LONG', `Offers can run for up to ${limits.maxDaysLong} days.`);
      if (await Promotion.exists({ code: body.code, active: true }))
        throw new ApiError(409, 'CODE_TAKEN', 'That code is already in use.');
      const { promotionOver } = await configAt('approvals');
      const done = await startPromotion(req, body.budget > promotionOver, body, {
        title: `Code ${body.code}: ${body.name}`,
        detail: `KIOSK pays up to ${formatMoney(body.budget)}`,
        amount: body.budget,
        subject: ['promotion', body.code],
        reason: 'A code KIOSK pays for, above the limit for one person',
      });
      return { ...(await promotionList()), ...done };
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
      const promotion = await Promotion.findOne({ id: params.id, businessId: { $exists: false } });
      if (!promotion) throw notFound('Promotion not found.');
      if (
        body.active &&
        promotion.code &&
        (await Promotion.exists({ code: promotion.code, active: true, id: { $ne: promotion.id } }))
      )
        throw new ApiError(409, 'CODE_TAKEN', 'A newer promotion is using that code.');
      await act(
        req,
        `${body.active ? 'Resumed' : 'Paused'} a promotion`,
        promotion.code ?? promotion.name,
        (session) => Promotion.updateOne({ id: promotion.id }, { $set: body }, { session }),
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
          if (body.action === 'stop') await stopCampaign({ id: params.id }, email, session);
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
      const referral = await Referral.findOne({ id: params.id, status: 'held' });
      if (!referral) throw new ApiError(409, 'ALREADY_DECIDED', 'This referral has already been decided.');
      await act(req, `${body.approve ? 'Paid' : 'Refused'} a held referral`, params.id, async (session) => {
        if (body.approve) return payReferral(referral.id, adminOf(req).user.email, session);
        const done = await Referral.updateOne(
          { id: referral.id, status: 'held' },
          { $set: { status: 'refused' } },
          { session },
        );
        if (!done.matchedCount) throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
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
      // Names of people are for those who already see them on orders.
      if (query.kind !== 'business') await checkSection(req, 'orders');
      if (query.kind === 'business')
        return {
          options: (
            await Business.find(query.q ? { name: like(query.q) } : {})
              .sort({ name: 1 })
              .limit(20)
          ).map((b) => ({ id: String(b.id), label: b.name })),
        };
      const people = await Account.find({
        deletion: { $exists: false },
        ...(query.q && { $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] }),
      }).limit(query.kind === 'customer' ? 20 : 500);
      if (query.kind === 'customer')
        return {
          options: people.map((p) => ({ id: String(p.id), label: `${p.name} · ${maskPhone(p.phone)}` })),
        };
      const found = await Rider.find({ accountId: { $in: people.map((p) => p.id) } }).limit(20);
      return {
        options: found.map((r) => ({
          id: String(r.id),
          label: people.find((p) => p.id === r.accountId)?.name ?? '',
        })),
      };
    },
  });
}
