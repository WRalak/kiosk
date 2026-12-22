import {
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
} from '@kiosk/shared';
import type { Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { guards, maybeAuth } from '../middleware/auth';
import { Account } from '../models/identity';
import { Business, Order, Product, type ProductDoc } from '../models/marketplace';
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
  const { optionalSession } = guards(deps);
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
    query: nearQuery.extend({ placement: z.enum(AD_PLACEMENTS) }),
    response: adsResponse,
    handler: async ({ query }, req) => {
      const live = await adsFor(deps, query.placement, viewerOf(req));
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
}
