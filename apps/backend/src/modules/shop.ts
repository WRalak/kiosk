import { addUp } from '../database/model';
import * as t from '../models';
import { STAFF_ACCESS } from '@kiosk/shared-types';
import {
  priceHistory,
  activeBody,
  addStaffBody,
  availableBody,
  businessHome,
  businessProduct,
  businessProductsResponse,
  businessPromotions,
  businessResponse,
  changeStaffBody,
  objectId,
  okResponse,
  productBody,
  promotionBody,
  staffResponse,
  updateBusinessBody,
} from '@kiosk/validation';
import { z } from 'zod';
import { transaction } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, staffOf } from '../middleware/auth';
import { Promotion } from '../models/commerce';
import { Account, RoleGrant } from '../models/identity';
import {
  Business,
  Order,
  Product,
  Rider,
  Staff,
  type ProductDoc,
  type Variant,
  RUNNING_LOW,
} from '../models/marketplace';
import { findOrCreateAccount } from '../services/accounts';
import { photo } from '../services/catalog';
import { configAt } from '../services/config';
import { dayStart } from '../services/finance';
import { consume } from '../services/rate-limit';
import { checkCategories } from '../services/categories';
import { isRestrictedShop, RESTRICTED, restrictedAmong } from '../services/restricted';
import { setHours } from '../services/hours';
import { countsEach, openStock, recount, totalOf } from '../services/stock';
import { zoneNamed } from '../services/zones';
import { notePrices, pricesOf } from '../services/prices';
import { attachFile } from '../services/storage';
import { toBusiness, VISIBLE } from './business';

const toProduct = (p: ProductDoc, restricted: boolean): z.input<typeof businessProduct> => ({
  id: String(p.id),
  name: p.name,
  description: p.description,
  section: p.section,
  price: p.price,
  wasPrice: p.wasPrice ?? null,
  variants: p.variants.map((v) => ({
    label: v.label,
    price: v.price,
    size: v.size ?? null,
    colour: v.colour ?? null,
    stock: v.stock ?? null,
  })),
  addons: p.addons.map((v) => ({ label: v.label, price: v.price })),
  stock: p.stock,
  lowStockAt: p.lowStockAt,
  available: p.available,
  images: p.images.map((i) => photo(i)!),
  prescription: p.flags?.prescription ?? false,
  ageRestricted: p.flags?.ageRestricted ?? false,
  restricted,
  fabric: p.fabric ?? null,
  measurements: p.measurements,
  makeDays: p.makeDays ?? null,
  finalSale: p.finalSale,
});
const oneProduct = async (p: ProductDoc) => toProduct(p, (await restrictedAmong([p.id])).has(p.id));

/** Running the shop: profile, products, offers and staff. Scoped to the business on the session. */
export function shopRoutes(api: Api, deps: Deps): void {
  const { requireStaff } = guards(deps);
  const common = { tag: 'Business', security: 'session' } as const;
  const id = z.object({ id: objectId });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/home',
    summary: 'Today at a glance',
    use: requireStaff(),
    response: businessHome,
    handler: async (_input, req) => {
      const { businessId, staffRole } = staffOf(req);
      const can = STAFF_ACCESS[staffRole];
      const today = { businessId, createdAt: { $gte: dayStart() }, ...VISIBLE };
      const [orders, waiting, preparing, outNow, lowStock, sales, live] = await Promise.all([
        Order.count({ ...today, status: { $nin: ['cancelled', 'rejected'] } }),
        Order.count({ businessId, status: 'pending', ...VISIBLE }),
        Order.count({ businessId, status: { $in: ['accepted', 'preparing'] }, ...VISIBLE }),
        Order.count({ businessId, status: { $in: ['picked_up', 'on_the_way'] }, ...VISIBLE }),
        Product.count({ businessId, available: true, $sql: RUNNING_LOW }),
        Order.totals<{ total: number }>(
          { total: addUp(t.orders.subtotal) },
          { businessId, status: 'delivered', deliveredAt: { $gte: dayStart() } },
        ),
        Order.findOne({
          businessId,
          status: { $in: ['rider_assigned', 'picked_up', 'on_the_way'] },
          riderId: { $exists: true },
        }).sort({ updatedAt: -1 }),
      ]);
      const rider = live && can.includes('orders') ? await Rider.findById(live.riderId!) : null;
      const person = rider && (await Account.findById(rider.accountId));
      return {
        ordersToday: orders,
        salesToday: can.includes('sales') ? sales[0]!.total : null,
        waiting,
        preparing,
        outNow,
        lowStock,
        liveOrder:
          live && rider && person
            ? { id: String(live.id), number: live.number, rider: person.name, plate: rider.plate ?? null }
            : null,
      };
    },
  });

  api.route({
    ...common,
    method: 'patch',
    path: '/v1/business/me',
    summary: 'Change the shop’s details. A new Till goes through support.',
    use: requireStaff('profile'),
    body: updateBusinessBody,
    response: businessResponse,
    handler: async ({ body }, req) => {
      const { businessId, staffRole } = staffOf(req);
      const { cover, radiusKm, deliveryHours, returnsPolicy, opensAt, closesAt, ...rest } = body;
      const business = await Business.findById(businessId).orFail();
      // Older apps send both times with every save, so only a real change may replace the week.
      const times = { from: opensAt ?? business.opensAt, to: closesAt ?? business.closesAt };
      const newTimes = times.from !== business.opensAt || times.to !== business.closesAt;
      if (newTimes && times.from === times.to)
        throw new ApiError(400, 'BAD_HOURS', 'Choose different times.');
      if (rest.subcategories) {
        const was = business.subcategories;
        const now = await checkCategories(business.category, rest.subcategories, was);
        // Otherwise a shop could take itself out of the kinds that need a licence.
        if (!now.restricted && (await isRestrictedShop(businessId)))
          throw new ApiError(
            409,
            'ASK_KIOSK',
            'Your shop is registered for age-restricted goods. Contact support to change what it sells.',
          );
      }
      for (const name of rest.areas ?? []) await zoneNamed(name);
      const photo = cover && (await attachFile(deps.storage, cover, 'product', auth(req).account.id));
      if (newTimes)
        await setHours(
          businessId,
          { week: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, periods: [times] })) },
          { by: auth(req).account.id, byKind: 'business' },
        );
      const changed = await Business.findOneAndUpdate(
        { id: businessId },
        {
          $set: {
            // Something to set, also when only the hours changed.
            updatedAt: new Date(),
            ...rest,
            ...(rest.areas && { areas: [...new Set(rest.areas)] }),
            ...(photo && { cover: photo }),
            ...(radiusKm != null && { radiusKm }),
            ...(deliveryHours && { deliveryHours }),
            ...(returnsPolicy && { returnsPolicy }),
          },
          $unset: {
            ...(radiusKm === null && { radiusKm: 1 }),
            ...(deliveryHours === null && { deliveryHours: 1 }),
            ...(returnsPolicy !== undefined && !returnsPolicy && { returnsPolicy: 1 }),
          },
        },
      ).orFail();
      return toBusiness(changed, staffRole);
    },
  });

  // ---- Products ----

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/products',
    summary: 'Products',
    use: requireStaff('products'),
    response: businessProductsResponse,
    handler: async (_input, req) => {
      const { businessId } = staffOf(req);
      const [products, marked] = await Promise.all([
        Product.find({ businessId }).sort({ section: 1, name: 1 }),
        Product.distinct('id', { businessId, $sql: RESTRICTED }),
      ]);
      return { products: products.map((p) => toProduct(p, marked.includes(p.id))) };
    },
  });

  type Saved = z.output<typeof productBody>;
  const PHOTOS = '/v1/photos/';
  /** Photos already on the product stay, in the order asked for. Anything else has to be this person's new upload. */
  const photosOf = async (body: Saved, had: string[], accountId: string) => {
    const wanted = body.images ?? (body.image ? [body.image] : had);
    const kept: string[] = [];
    for (const image of wanted) {
      const key = image.startsWith(PHOTOS) ? image.slice(PHOTOS.length) : image;
      kept.push(had.includes(key) ? key : await attachFile(deps.storage, key, 'product', accountId));
    }
    return [...new Set(kept)];
  };
  /** The sizes and colours asked for. A size keeps the count it has; only a new one starts with the count given. */
  const variantsOf = (body: Saved, had: Variant[]) => {
    const each = had.some((v) => v.stock !== undefined) || body.variants.some((v) => v.stock !== null);
    return body.variants.map(({ label, price, size, colour, stock }) => ({
      label,
      price,
      ...(size && { size }),
      ...(colour && { colour }),
      ...(each && { stock: had.find((v) => v.label === label)?.stock ?? stock ?? 0 }),
    }));
  };
  const save = async (body: Saved, accountId: string, had?: ProductDoc) => {
    const { image: _image, images: _images, stock: _stock, variants: _variants, ...given } = body;
    const { prescription, ageRestricted, wasPrice, makeDays, fabric, ...rest } = given;
    return {
      $set: {
        ...rest,
        ...(wasPrice !== null && { wasPrice }),
        ...(makeDays !== null && { makeDays }),
        ...(fabric && { fabric }),
        images: await photosOf(body, had?.images ?? [], accountId),
        'flags.prescription': prescription,
        // Once something is marked as having a minimum age, only KIOSK can say that it hasn't.
        ...(ageRestricted && { 'flags.ageRestricted': true }),
        // What staff looked at was the old name.
        ...(had && had.name !== rest.name && { 'flags.ageCleared': false }),
      },
      $unset: {
        ...(wasPrice === null && { wasPrice: 1 }),
        ...(makeDays === null && { makeDays: 1 }),
        ...(!fabric && { fabric: 1 }),
      },
    };
  };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/products',
    summary: 'Add a product',
    use: requireStaff('products'),
    status: 201,
    body: productBody,
    response: businessProduct,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account.id;
      if ((await Product.count({ businessId })) >= 2000)
        throw new ApiError(409, 'TOO_MANY', 'You can list up to 2,000 products.');
      const { $set } = await save(body, by);
      const variants = variantsOf(body, []);
      const stock = countsEach({ variants }) ? totalOf(variants) : (body.stock ?? 0);
      const product = await transaction(async (session) => {
        const [made] = await Product.create([{ ...$set, variants, businessId, stock }], { session });
        await openStock({ productId: made!.id, businessId, by }, stock, session);
        return made!;
      });
      return oneProduct(product);
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/business/products/:id',
    summary: 'Change a product. Stock changes go through inventory.',
    use: requireStaff('products'),
    params: id,
    body: productBody,
    response: businessProduct,
    handler: async ({ params, body }, req) => {
      const { businessId } = staffOf(req);
      const by = auth(req).account.id;
      const mine = { id: params.id, businessId };
      const before = await Product.findOne(mine);
      if (!before) throw notFound('Product not found.');
      const { $set, $unset } = await save(body, by, before);
      const product = await transaction(async (session) => {
        const now = await Product.findOne(mine).session(session).forUpdate().orFail();
        const variants = variantsOf(body, now.variants);
        const stock = await recount(now, variants, by, session);
        await notePrices(
          now,
          { price: body.price, wasPrice: body.wasPrice, variants, addons: body.addons },
          by,
          session,
        );
        return Product.findOneAndUpdate(
          mine,
          { $set: { ...$set, variants, stock }, $unset },
          { session },
        ).orFail();
      });
      return oneProduct(product);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/business/products/:id/available',
    summary: 'Show or hide a product',
    use: requireStaff('products'),
    params: id,
    body: availableBody,
    response: businessProduct,
    handler: async ({ params, body }, req) => {
      const product = await Product.findOneAndUpdate(
        {
          id: params.id,
          businessId: staffOf(req).businessId,
          // KIOSK took it down; only KIOSK can put it back.
          ...(body.available && { blocked: { $ne: true } }),
        },
        { $set: { available: body.available } },
        {},
      );
      if (!product) {
        if (await Product.exists({ id: params.id, businessId: staffOf(req).businessId, blocked: true }))
          throw new ApiError(409, 'BLOCKED', 'KIOSK has hidden this listing. Contact support.');
        throw notFound('Product not found.');
      }
      return oneProduct(product);
    },
  });

  api.route({
    ...common,
    method: 'delete',
    path: '/v1/business/products/:id',
    summary: 'Remove a product. Past orders keep their own copy of its details.',
    use: requireStaff('products'),
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await Product.deleteOne({ id: params.id, businessId: staffOf(req).businessId });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/business/products/:id/prices',
    summary: 'Every change of this product’s prices, newest first, and who made it',
    use: requireStaff('products'),
    params: id,
    response: priceHistory,
    handler: ({ params }, req) => pricesOf({ businessId: staffOf(req).businessId, productId: params.id }),
  });

  // ---- Promotions ----

  const promotions = async (businessId: string) => {
    const list = await Promotion.find({ businessId }).sort({ createdAt: -1 }).limit(50);
    const products = await Product.find({ id: { $in: list.flatMap((p) => p.productIds) } }).select('name');
    return {
      promotions: list.map((p) => ({
        id: String(p.id),
        name: p.name,
        type: p.type,
        value: p.value,
        products: p.productIds.flatMap((x) => products.find((y) => y.id === x)?.name ?? []),
        startsAt: p.startsAt.toISOString(),
        endsAt: p.endsAt.toISOString(),
        active: p.active && p.endsAt > new Date(),
        redemptions: p.redemptions,
        spent: p.spent,
      })),
    };
  };
  const promoRoute = { ...common, use: requireStaff('promotions'), response: businessPromotions } as const;

  api.route({
    ...promoRoute,
    method: 'get',
    path: '/v1/business/promotions',
    summary: 'This shop’s offers',
    handler: async (_input, req) => promotions(staffOf(req).businessId),
  });
  api.route({
    ...promoRoute,
    method: 'post',
    path: '/v1/business/promotions',
    summary: 'Start an offer. The business pays for it.',
    status: 201,
    body: promotionBody,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const { days, ...offer } = body;
      const limits = await configAt('promotions');
      if (offer.type === 'percent' && offer.value > limits.maxPercent)
        throw new ApiError(400, 'TOO_BIG', `Offers can be up to ${limits.maxPercent}% off.`);
      if (days > limits.maxDaysLong)
        throw new ApiError(400, 'TOO_LONG', `Offers can run for up to ${limits.maxDaysLong} days.`);
      const products = await Product.find({ id: { $in: offer.productIds }, businessId });
      if (products.length !== new Set(offer.productIds).size) throw notFound('Product not found.');
      if (['fixed', 'deal'].includes(offer.type) && products.some((p) => offer.value >= p.price))
        throw new ApiError(400, 'TOO_BIG', 'That’s not less than the price of every product you chose.');
      const startsAt = new Date();
      await Promotion.create({
        ...offer,
        businessId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + days * 86_400_000),
      });
      return promotions(businessId);
    },
  });
  api.route({
    ...promoRoute,
    method: 'post',
    path: '/v1/business/promotions/:id/active',
    summary: 'Pause or resume an offer',
    params: id,
    body: activeBody,
    handler: async ({ params, body }, req) => {
      const { businessId } = staffOf(req);
      const changed = await Promotion.updateOne({ id: params.id, businessId }, { $set: body });
      if (!changed.matchedCount) throw notFound('Offer not found.');
      return promotions(businessId);
    },
  });

  // ---- Staff ----

  const staffList = async (businessId: string, me: string) => {
    const staff = await Staff.find({ businessId, active: true }).sort({ createdAt: 1 });
    const people = await Account.find({ id: { $in: staff.map((s) => s.accountId) } });
    return {
      staff: staff.map((s) => {
        const person = people.find((p) => p.id === s.accountId);
        return {
          id: String(s.id),
          name: person?.name || 'Hasn’t signed in yet',
          phone: person?.phone ?? '',
          staffRole: s.staffRole,
          you: s.accountId === me,
        };
      }),
    };
  };
  const staffRoute = { ...common, use: requireStaff('staff'), response: staffResponse } as const;

  api.route({
    ...staffRoute,
    method: 'get',
    path: '/v1/business/staff',
    summary: 'People who work here',
    handler: async (_input, req) => staffList(staffOf(req).businessId, auth(req).account.id),
  });
  api.route({
    ...staffRoute,
    method: 'post',
    path: '/v1/business/staff',
    summary: 'Add someone by phone. They sign in with their own number.',
    status: 201,
    body: addStaffBody,
    handler: async ({ body }, req) => {
      const { businessId } = staffOf(req);
      const { account: me } = auth(req);
      await consume(`staff:${businessId}`, 20, 3600);
      const { account } = await findOrCreateAccount(body.phone);
      const grant = await RoleGrant.findOne({ accountId: account.id, role: 'business' });
      if (grant && grant.status !== 'rejected' && grant.businessId !== businessId)
        throw new ApiError(409, 'WORKS_ELSEWHERE', 'This person is already with another business on KIOSK.');
      const existing = await Staff.findOne({ businessId, accountId: account.id });
      if (existing?.staffRole === 'owner') throw new ApiError(409, 'IS_OWNER', 'This person is the owner.');
      await transaction(async (session) => {
        await Staff.updateOne(
          { businessId, accountId: account.id },
          { $set: { staffRole: body.staffRole, active: true } },
          { upsert: true, session },
        );
        await RoleGrant.updateOne(
          { accountId: account.id, role: 'business' },
          { $set: { status: 'approved', businessId, staffRole: body.staffRole }, $unset: { note: 1 } },
          { upsert: true, session },
        );
      });
      const business = await Business.findById(businessId).orFail();
      deps.background(
        deps.sms.send(
          account.phone,
          `KIOSK: ${me.name} added you to ${business.name}. Sign in to the KIOSK app with this number and switch to Business.`,
        ),
        'Staff SMS',
      );
      return staffList(businessId, me.id);
    },
  });
  api.route({
    ...staffRoute,
    method: 'patch',
    path: '/v1/business/staff/:id',
    summary: 'Change what someone can open',
    params: id,
    body: changeStaffBody,
    handler: async ({ params, body }, req) => {
      const { businessId } = staffOf(req);
      const person = await Staff.findOneAndUpdate(
        { id: params.id, businessId, active: true, staffRole: { $ne: 'owner' } },
        { $set: { staffRole: body.staffRole } },
      );
      if (!person) throw notFound('Person not found.');
      await RoleGrant.updateOne(
        { accountId: person.accountId, role: 'business', businessId },
        { $set: { staffRole: body.staffRole } },
      );
      return staffList(businessId, auth(req).account.id);
    },
  });
  api.route({
    ...staffRoute,
    method: 'delete',
    path: '/v1/business/staff/:id',
    summary: 'Remove someone. It takes effect on their next tap.',
    params: id,
    handler: async ({ params }, req) => {
      const { businessId } = staffOf(req);
      await transaction(async (session) => {
        const person = await Staff.findOneAndUpdate(
          { id: params.id, businessId, active: true, staffRole: { $ne: 'owner' } },
          { $set: { active: false } },
          { session },
        );
        if (!person) throw notFound('Person not found.');
        await RoleGrant.deleteOne({ accountId: person.accountId, role: 'business', businessId }, { session });
      });
      return staffList(businessId, auth(req).account.id);
    },
  });
}
