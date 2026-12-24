import { CATEGORY_KEYS } from '@kiosk/shared-types';
import {
  categoriesResponse,
  reportProductBody,
  shownCategories,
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
import { Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards, maybeAuth } from '../middleware/auth';
import { Account } from '../models/identity';
import { Promotion } from '../models/commerce';
import { Business, Order, Product, ProductReport, type ProductDoc } from '../models/marketplace';
import { configAt } from '../services/config';
import { consume } from '../services/rate-limit';
import { adsFor, countAd } from '../services/growth';
import { matches, photo, searchBusinesses, storefront, toCards } from '../services/catalog';
import { isReviewer } from '../services/orders';

const toProduct = (p: ProductDoc, businessName: string): z.input<typeof catalogProduct> => ({
  id: String(p._id),
  businessId: String(p.businessId),
  businessName,
  name: p.name,
  description: p.description,
  section: p.section,
  price: p.price,
  wasPrice: p.wasPrice ?? null,
  variants: p.variants,
  addons: p.addons,
  inStock: p.stock > 0,
  prescription: p.flags?.prescription ?? false,
  ageRestricted: p.flags?.ageRestricted ?? false,
  images: p.images.map((i) => photo(i)!),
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
    const business = await Business.findOne({ _id: businessId, status: 'active', review: review(req) });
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
      const businesses = await Business.find({ status: 'active', review: review(req) }).select('name');
      const names = new Map(businesses.map((b) => [String(b._id), b.name]));
      const products = await Product.find({
        name: matches(query.q),
        available: true,
        businessId: { $in: businesses.map((b) => b._id) },
      })
        .sort({ name: 1, _id: 1 })
        .limit(50);
      return { products: products.map((p) => toProduct(p, names.get(String(p.businessId))!)) };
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
    handler: async ({ params, query }, req) => storefront(await find(params.id, req), query.near),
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
      const products = await Product.find({ businessId: business._id, available: true }).sort({
        section: 1,
        name: 1,
      });
      return { products: products.map((p) => toProduct(p, business.name)) };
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
      const orders = await Order.find({ businessId: business._id, rating: { $exists: true } })
        .sort({ ratedAt: -1 })
        .limit(30);
      const accounts = await Account.find({ _id: { $in: orders.map((o) => o.customerId) } });
      return {
        reviews: orders.map((o) => ({
          rating: o.rating!,
          name: accounts.find((a) => a._id.equals(o.customerId))?.name.split(' ')[0] || 'Customer',
          at: o.ratedAt!.toISOString(),
        })),
      };
    },
  });

  const viewerOf = (req: Request) => String(maybeAuth(req)?.account._id ?? req.ip);
  api.route({
    ...common,
    method: 'get',
    use: [optionalSession],
    path: '/v1/catalog/ads',
    summary: 'Paid placements running now, always labelled Sponsored. Empty while advertising is off.',
    query: nearQuery.extend({
      placement: z.enum(AD_PLACEMENTS),
      category: z.enum(CATEGORY_KEYS).optional(),
    }),
    response: adsResponse,
    handler: async ({ query }, req) => {
      const live = await adsFor(deps, query.placement, viewerOf(req), query.category);
      const businesses = await Business.find({
        _id: { $in: live.map((c) => c.businessId) },
        status: 'active',
      });
      const cards = await toCards(businesses, query.near);
      return {
        ads: live.flatMap((c) => {
          const business = cards.find((b) => b.id === String(c.businessId));
          return business
            ? [
                {
                  id: String(c._id),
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
      await countAd(deps, new Types.ObjectId(params.id), 'clicks', viewerOf(req));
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
      const [catalog, offers] = await Promise.all([
        configAt('catalog'),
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
        categories: shownCategories(catalog),
        welcome: offer ? { code: offer.code!, title: offer.name } : null,
      };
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
      await consume(`report:${account._id}`, 20, 86_400);
      if (!(await Product.exists({ _id: params.id }))) throw notFound('Product not found.');
      const saved = await ProductReport.updateOne(
        { productId: params.id, accountId: account._id },
        { $set: body },
        { upsert: true },
      );
      if (saved.upsertedCount) await Product.updateOne({ _id: params.id }, { $inc: { reports: 1 } });
      return { ok: true as const };
    },
  });
}
