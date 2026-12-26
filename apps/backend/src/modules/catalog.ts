import {
  categoriesResponse,
  categoryKey,
  reportProductBody,
  businessesResponse,
  catalogQuery,
  objectId,
  productSearchQuery,
  productsResponse,
  reviewsResponse,
  storefrontResponse,
  AD_PLACEMENTS,
  adsResponse,
  nearQuery,
  okResponse,
  type catalogProduct,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, maybeAuth } from '../middleware/auth';
import { Account } from '../models/identity';
import { Promotion, SavedProduct } from '../models/commerce';
import { Business, Order, Product, ProductReport, type ProductDoc } from '../models/marketplace';
import { shownCategories } from '../services/categories';
import { productsShown, restrictedAmong, restrictedNow, shopsShown } from '../services/restricted';
import { inStock } from '../services/stock';
import { consume } from '../services/rate-limit';
import { adsFor, countAd } from '../services/growth';
import { matches, photo, searchBusinesses, storefront, toCards } from '../services/catalog';
import { isReviewer } from '../services/orders';

/** One person's saved products, so that a script can't fill the table. */
const MOST_SAVED = 200;

const toProduct = (
  p: ProductDoc,
  businessName: string,
  aged: Set<string>,
): z.input<typeof catalogProduct> => ({
  id: String(p.id),
  businessId: String(p.businessId),
  businessName,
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
    inStock: inStock(p, v),
  })),
  addons: p.addons,
  inStock: inStock(p),
  prescription: p.flags?.prescription ?? false,
  ageRestricted: aged.has(p.id),
  images: p.images.map((i) => photo(i)!),
  fabric: p.fabric ?? null,
  measurements: p.measurements,
  makeDays: p.makeDays ?? null,
  finalSale: p.finalSale,
});

/** Open to guests. A session only matters for store reviewers, who see their own test businesses. */
export function catalogRoutes(api: Api, deps: Deps): void {
  const { optionalSession, requireRole } = guards(deps);
  const common = { tag: 'Catalog', security: 'public', method: 'get' } as const;
  const id = z.object({ id: objectId });
  const review = (req: Request) => {
    const phone = maybeAuth(req)?.account.phone;
    return phone !== undefined && isReviewer(deps, phone);
  };
  const find = async (businessId: string, req: Request) => {
    const business = await Business.findOne({
      id: businessId,
      status: 'active',
      review: review(req),
      ...shopsShown(await restrictedNow()),
    });
    if (!business) throw notFound('Business not found.');
    return business;
  };

  api.route({
    ...common,
    path: '/v1/catalog/businesses',
    summary: 'Search and filter businesses',
    use: [optionalSession],
    query: catalogQuery,
    response: businessesResponse,
    handler: ({ query }, req) => searchBusinesses(query, review(req)),
  });

  api.route({
    ...common,
    path: '/v1/catalog/products',
    summary: 'Search products across businesses',
    use: [optionalSession],
    query: productSearchQuery,
    response: productsResponse,
    handler: async ({ query }, req) => {
      const rule = await restrictedNow();
      const all = await Business.find({ status: 'active', review: review(req), ...shopsShown(rule) });
      const cards = query.near || query.to ? await toCards(all, query.near, query.to) : null;
      const businesses = cards ? all.filter((b) => cards.some((c) => c.id === b.id && c.delivers)) : all;
      const names = new Map(businesses.map((b) => [String(b.id), b.name]));
      const products = await Product.find({
        name: matches(query.q),
        available: true,
        businessId: { $in: businesses.map((b) => b.id) },
        $and: [productsShown(rule)],
      })
        .sort({ name: 1, id: 1 })
        .limit(50);
      const aged = await restrictedAmong(products.map((p) => p.id));
      return { products: products.map((p) => toProduct(p, names.get(String(p.businessId))!, aged)) };
    },
  });

  api.route({
    ...common,
    path: '/v1/catalog/businesses/:id',
    summary: 'A storefront',
    use: [optionalSession],
    params: id,
    query: nearQuery,
    response: storefrontResponse,
    handler: async ({ params, query }, req) => storefront(await find(params.id, req), query.near, query.to),
  });

  api.route({
    ...common,
    path: '/v1/catalog/businesses/:id/products',
    summary: 'A storefront’s menu',
    use: [optionalSession],
    params: id,
    response: productsResponse,
    handler: async ({ params }, req) => {
      const business = await find(params.id, req);
      const products = await Product.find({
        businessId: business.id,
        available: true,
        ...productsShown(await restrictedNow()),
      }).sort({
        section: 1,
        name: 1,
      });
      const aged = await restrictedAmong(products.map((p) => p.id));
      return { products: products.map((p) => toProduct(p, business.name, aged)) };
    },
  });

  api.route({
    ...common,
    path: '/v1/catalog/businesses/:id/reviews',
    summary: 'Latest ratings, by first name only',
    use: [optionalSession],
    params: id,
    response: reviewsResponse,
    handler: async ({ params }, req) => {
      const business = await find(params.id, req);
      const orders = await Order.find({ businessId: business.id, rating: { $exists: true } })
        .sort({ ratedAt: -1 })
        .limit(30);
      const accounts = await Account.find({ id: { $in: orders.map((o) => o.customerId) } });
      return {
        reviews: orders.map((o) => ({
          rating: o.rating!,
          name: accounts.find((a) => a.id === o.customerId)?.name.split(' ')[0] || 'Customer',
          at: o.ratedAt!.toISOString(),
        })),
      };
    },
  });

  const viewerOf = (req: Request) => String(maybeAuth(req)?.account.id ?? req.ip);
  api.route({
    ...common,
    method: 'get',
    use: [optionalSession],
    path: '/v1/catalog/ads',
    summary: 'Paid placements running now, always labelled Sponsored. Empty while advertising is off.',
    query: nearQuery.extend({
      placement: z.enum(AD_PLACEMENTS),
      category: categoryKey.optional(),
    }),
    response: adsResponse,
    handler: async ({ query }, req) => {
      const live = await adsFor(deps, query.placement, viewerOf(req), query.category);
      const businesses = await Business.find({
        id: { $in: live.map((c) => c.businessId) },
        status: 'active',
        ...shopsShown(await restrictedNow()),
      });
      const cards = (await toCards(businesses, query.near, query.to)).filter((c) => c.delivers !== false);
      return {
        ads: live.flatMap((c) => {
          const business = cards.find((b) => b.id === String(c.businessId));
          return business
            ? [
                {
                  id: String(c.id),
                  title: c.title,
                  business,
                  productId: c.productId ? String(c.productId) : null,
                },
              ]
            : [];
        }),
      };
    },
  });
  api.route({
    ...common,
    method: 'post',
    use: [optionalSession],
    path: '/v1/catalog/ads/:id/click',
    summary: 'Someone opened a paid placement',
    params: z.object({ id: objectId }),
    response: okResponse,
    handler: async ({ params }, req) => {
      await countAd(deps, params.id, 'clicks', viewerOf(req));
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/catalog/categories',
    summary: 'Categories to show, in order',
    response: categoriesResponse,
    handler: async () => {
      const now = new Date();
      const [shown, offers] = await Promise.all([
        shownCategories(),
        Promotion.find({
          businessId: { $exists: false },
          code: { $exists: true },
          firstOrderOnly: true,
          active: true,
          startsAt: { $lte: now },
          endsAt: { $gt: now },
        }).sort({ createdAt: -1 }),
      ]);
      const offer = offers.find((p) => !p.budget || p.spent < p.budget);
      return {
        ...shown,
        welcome: offer ? { code: offer.code!, title: offer.name } : null,
      };
    },
  });
  const saving = { tag: 'Customer', security: 'session', use: requireRole('customer') } as const;
  api.route({
    ...saving,
    method: 'get',
    path: '/v1/customer/saved-products',
    summary: 'Saved products, newest first. One that is no longer sold is left out.',
    response: productsResponse,
    handler: async (_, req) => {
      const rule = await restrictedNow();
      const saved = await SavedProduct.find({ accountId: auth(req).account.id })
        .sort({ createdAt: -1, id: -1 })
        .limit(MOST_SAVED);
      const found = await Product.find({
        id: { $in: saved.map((s) => s.productId) },
        available: true,
        $and: [productsShown(rule)],
      });
      const shops = await Business.find({
        id: { $in: found.map((p) => p.businessId) },
        status: 'active',
        review: review(req),
        ...shopsShown(rule),
      });
      const names = new Map(shops.map((b) => [b.id, b.name]));
      const aged = await restrictedAmong(found.map((p) => p.id));
      return {
        products: saved.flatMap((s) => {
          const p = found.find((f) => f.id === s.productId);
          const name = p && names.get(p.businessId);
          return p && name ? [toProduct(p, name, aged)] : [];
        }),
      };
    },
  });
  api.route({
    ...saving,
    method: 'put',
    path: '/v1/customer/saved-products/:id',
    summary: 'Save a product',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      const accountId = auth(req).account.id;
      const product = await Product.findOne({
        id: params.id,
        available: true,
        $and: [productsShown(await restrictedNow())],
      });
      if (!product) throw notFound('Product not found.');
      await find(product.businessId, req);
      const key = { accountId, productId: params.id };
      if ((await SavedProduct.count({ accountId })) >= MOST_SAVED && !(await SavedProduct.exists(key)))
        throw new ApiError(409, 'TOO_MANY_SAVED', `You can save ${MOST_SAVED} products. Remove one first.`);
      await SavedProduct.updateOne(key, { $setOnInsert: key }, { upsert: true });
      return { ok: true as const };
    },
  });
  api.route({
    ...saving,
    method: 'delete',
    path: '/v1/customer/saved-products/:id',
    summary: 'Remove a saved product',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await SavedProduct.deleteOne({ accountId: auth(req).account.id, productId: params.id });
      return { ok: true as const };
    },
  });

  api.route({
    tag: 'Catalog',
    security: 'session',
    use: requireRole('customer'),
    method: 'post',
    path: '/v1/catalog/products/:id/report',
    summary: 'Tell KIOSK something is wrong with a listing',
    params: z.object({ id: objectId }),
    body: reportProductBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const { account } = auth(req);
      await consume(`report:${account.id}`, 20, 86_400);
      if (!(await Product.exists({ id: params.id }))) throw notFound('Product not found.');
      const saved = await ProductReport.updateOne(
        { productId: params.id, accountId: account.id },
        { $set: body },
        { upsert: true },
      );
      if (saved.upsertedCount) await Product.updateOne({ id: params.id }, { $inc: { reports: 1 } });
      return { ok: true as const };
    },
  });
}
