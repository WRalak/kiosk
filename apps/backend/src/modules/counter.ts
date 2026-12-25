import { availabilityOf } from '../services/hours';
import { configAt } from '../services/config';
import { fromLocal, localTime } from '@kiosk/utilities';
import {
  branchBody,
  branchesResponse,
  counterSaleBody,
  daySummary,
  dayQuery,
  objectId,
} from '@kiosk/validation';
import type { COUNTER_METHODS } from '@kiosk/shared-types';
import type { Request } from 'express';
import { z } from 'zod';
import { isDuplicate, transaction } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, staffOf } from '../middleware/auth';
import { Account, RoleGrant } from '../models/identity';
import { Business, CounterSale, Order, Product, Staff, RUNNING_LOW } from '../models/marketplace';
import { consume } from '../services/rate-limit';
import { moveStock } from '../services/stock';
import { zoneNamed } from '../services/zones';
import { VISIBLE } from './business';

const DAY = 86_400_000;
const today = () => localTime(new Date()).toISOString().slice(0, 10);

/** The shop's own day: what it sold on KIOSK and at the counter, and its branches. */
export function counterRoutes(api: Api, deps: Deps): void {
  const { requireStaff } = guards(deps);
  const common = { tag: 'Business', security: 'session' } as const;
  const id = z.object({ id: objectId });
  const selling = { ...common, use: requireStaff('sales'), response: daySummary } as const;

  const dayOf = async (businessId: string, day: string): Promise<z.input<typeof daySummary>> => {
    const from = fromLocal(day, '00:00');
    const during = { $gte: from, $lt: new Date(from.getTime() + DAY) };
    const [orders, sales, low] = await Promise.all([
      Order.find({ businessId, status: 'delivered', deliveredAt: during, ...VISIBLE }),
      CounterSale.find({ businessId, createdAt: during }).sort({ createdAt: -1 }),
      Product.find({ businessId, available: true, $sql: RUNNING_LOW }).sort({ stock: 1 }).limit(10),
    ]);
    const people = await Account.find({ id: { $in: sales.map((s) => s.by) } }).select('name');
    const kept = sales.filter((s) => !s.voidedAt);
    const took = (method: (typeof COUNTER_METHODS)[number]) =>
      kept.reduce((n, s) => n + (s.method === method ? s.total : 0), 0);
    /** What was sold, before KIOSK's commission. The money page has what is paid out. */
    const worth = (list: typeof orders) => list.reduce((n, o) => n + o.subtotal, 0);
    const cashOrders = orders.filter((o) => o.paymentMethod === 'cash');
    // Riders hand customers' cash to KIOSK. Only the shop's own staff, or pickup, bring it to the drawer.
    const ownCash = cashOrders
      .filter((o) => !o.address || o.deliveryMode === 'own_staff')
      .reduce((n, o) => n + o.total, 0);

    const best = new Map<string, { qty: number; total: number }>();
    const add = (name: string, qty: number, total: number) => {
      const row = best.get(name) ?? { qty: 0, total: 0 };
      best.set(name, { qty: row.qty + qty, total: row.total + total });
    };
    for (const o of orders) for (const i of o.items) add(i.name, i.qty, i.unitPrice * i.qty);
    for (const s of kept) for (const i of s.items) add(i.name, i.qty, i.total);

    const counter = kept.reduce((n, s) => n + s.total, 0);
    return {
      day,
      online: {
        orders: orders.length,
        total: worth(orders),
        inApp: worth(orders) - worth(cashOrders),
        cash: worth(cashOrders),
      },
      counter: {
        sales: kept.length,
        total: counter,
        cash: took('cash'),
        mobileMoney: took('mobile_money'),
        credit: took('credit'),
      },
      total: worth(orders) + counter,
      cashExpected: took('cash') + ownCash,
      best: [...best]
        .map(([name, row]) => ({ name, ...row }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 5),
      lowStock: low.map((p) => ({ name: p.name, stock: p.stock })),
      sales: sales.map((s) => ({
        id: String(s.id),
        at: s.createdAt.toISOString(),
        by: people.find((p) => p.id === s.by)?.name || 'Someone',
        method: s.method,
        reference: s.reference ?? null,
        note: s.note ?? null,
        items: s.items.map((i) => ({ name: i.name, qty: i.qty, total: i.total })),
        total: s.total,
        voided: Boolean(s.voidedAt),
      })),
    };
  };

  api.route({
    ...selling,
    method: 'get',
    path: '/v1/business/day',
    summary: 'One day’s sales, on KIOSK and at the counter',
    query: dayQuery,
    handler: async ({ query }, req) => dayOf(staffOf(req).businessId, query.day ?? today()),
  });

  api.route({
    ...selling,
    method: 'post',
    path: '/v1/business/counter-sales',
    summary: 'Write down a sale made at the counter. Stock goes down with it.',
    status: 201,
    body: counterSaleBody,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account.id;
      const products = await Product.find({ id: { $in: body.items.map((i) => i.productId) }, businessId });
      const items = body.items.map(({ productId, variant, qty }) => {
        const product = products.find((p) => String(p.id) === productId);
        if (!product) throw notFound('Product not found.');
        const size = product.variants.find((v) => v.label === variant);
        if (product.variants.length && !size)
          throw new ApiError(400, 'NO_SIZE', `Choose a size for ${product.name}.`);
        return {
          productId: product.id,
          variant: size?.label,
          madeToOrder: Boolean(product.makeDays),
          name: size ? `${product.name}, ${size.label}` : product.name,
          qty,
          total: (size?.price ?? product.price) * qty,
        };
      });
      const sale = {
        businessId,
        by,
        clientKey: body.clientKey,
        items: [...items, ...(body.other ? [{ name: 'Other', qty: 1, total: body.other }] : [])],
        total: items.reduce((n, i) => n + i.total, body.other),
        method: body.method,
        ...(body.reference && { reference: body.reference }),
        ...(body.note && { note: body.note }),
      };
      try {
        await transaction(async (session) => {
          await CounterSale.create([sale], { session });
          for (const { productId, variant, qty, madeToOrder } of items)
            if (!madeToOrder)
              await moveStock(
                { productId, variant, businessId, change: -qty, reason: 'counter', by },
                session,
              );
        });
      } catch (err) {
        if (!isDuplicate(err)) throw err;
        // The same tap sent twice is one sale. Another sale with the same code is not.
        if (!(await CounterSale.exists({ businessId, clientKey: body.clientKey })))
          throw new ApiError(409, 'CODE_USED', `${body.reference} is already on another sale.`);
      }
      return dayOf(businessId, today());
    },
  });

  api.route({
    ...selling,
    method: 'post',
    path: '/v1/business/counter-sales/:id/void',
    summary: 'Take back a sale written down today. It stays in the list, crossed out.',
    params: id,
    handler: async ({ params }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account.id;
      await transaction(async (session) => {
        const sale = await CounterSale.findOneAndUpdate(
          {
            id: params.id,
            businessId,
            voidedAt: { $exists: false },
            createdAt: { $gte: fromLocal(today(), '00:00') },
          },
          { $set: { voidedAt: new Date(), voidedBy: by }, $unset: { reference: 1 } },
          { session },
        );
        if (!sale) throw new ApiError(409, 'CANT_VOID', 'Only today’s sales can be taken back, once.');
        for (const { productId, variant, qty, madeToOrder } of sale.items)
          if (productId && !madeToOrder && (await Product.exists({ id: productId, businessId }, { session })))
            await moveStock({ productId, variant, businessId, change: qty, reason: 'counter', by }, session);
      });
      return dayOf(businessId, today());
    },
  });

  // ---- Branches ----
  const branches = async (req: Request): Promise<z.input<typeof branchesResponse>> => {
    const { businessId } = staffOf(req);
    const opening = await configAt('opening');
    const mine = await Staff.distinct('businessId', { accountId: auth(req).account.id, active: true });
    const shops = await Business.find({ id: { $in: mine } }).sort({ createdAt: 1 });
    return {
      branches: shops.map((b) => ({
        id: String(b.id),
        name: b.name,
        estate: b.estate,
        status: b.status,
        open: availabilityOf(b, opening).accepting,
        current: b.id === businessId,
        main: !b.parentId,
      })),
    };
  };
  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/branches',
    summary: 'The branches this person works at',
    use: requireStaff(),
    response: branchesResponse,
    handler: async (_input, req) => branches(req),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/branches',
    summary: 'Ask for another branch. KIOSK checks it before it can open.',
    status: 201,
    use: requireStaff('staff'),
    body: branchBody,
    response: branchesResponse,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const accountId = auth(req).account.id;
      await consume(`branch:${businessId}`, 5, DAY / 1000);
      await zoneNamed(body.estate);
      const from = await Business.findById(businessId).orFail();
      const main = from.parentId ? await Business.findById(from.parentId).orFail() : from;
      if (main.status !== 'active')
        throw new ApiError(409, 'NOT_ACTIVE', 'Your shop has to be approved first.');
      const { location, ...details } = body;
      await transaction(async (session) => {
        // Same owner, category, Till and papers. Its own place, stock, staff and orders.
        const [branch] = await Business.create(
          [
            {
              ...details,
              ...(location && { location: { type: 'Point', coordinates: [location.lng, location.lat] } }),
              parentId: main.id,
              category: main.category,
              opensAt: main.opensAt,
              closesAt: main.closesAt,
              week: main.week,
              specialDays: main.specialDays,
              timezone: main.timezone,
              takesScheduled: main.takesScheduled,
              deliveryModes: main.deliveryModes,
              minOrder: main.minOrder,
              till: main.till,
              tillKind: main.tillKind,
              kraPin: main.kraPin,
              documents: main.documents,
              cover: main.cover,
              review: main.review,
              status: 'pending',
              open: false,
            },
          ],
          { session },
        );
        await Staff.create([{ businessId: branch!.id, accountId, staffRole: 'owner' }], { session });
      });
      return branches(req);
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/branches/:id/open',
    summary: 'Show another branch in the app',
    params: id,
    use: requireStaff(),
    response: branchesResponse,
    handler: async ({ params }, req) => {
      const accountId = auth(req).account.id;
      const job = await Staff.findOne({ businessId: params.id, accountId, active: true });
      const shop = job && (await Business.findById(job.businessId));
      if (!job || !shop) throw notFound('Branch not found.');
      if (shop.status === 'pending')
        throw new ApiError(409, 'NOT_ACTIVE', 'KIOSK hasn’t approved this branch yet.');
      // The role is read from the staff list, never from the app.
      await RoleGrant.updateOne(
        { accountId, role: 'business', status: 'approved' },
        { $set: { businessId: shop.id, staffRole: job.staffRole } },
      );
      Object.assign(auth(req), { businessId: shop.id, staffRole: job.staffRole });
      return branches(req);
    },
  });
}
