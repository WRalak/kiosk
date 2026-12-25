import { sql } from 'drizzle-orm';
import { within, type Filter } from '../database/model';
import { businesses } from '../models/marketplace';
import { deliveryPrice, distanceKm } from '@kiosk/utilities';
import { delivers, placeAt, reach } from './area';
import { productsShown, restrictedNow, shopsShown } from './restricted';
import type { BusinessCard, CatalogQuery } from '@kiosk/validation';
import { Promotion, Zone } from '../models/commerce';
import { configAt } from './config';
import { availabilityOf, hoursForCustomer } from './hours';
import { Business, Product, type BusinessDoc } from '../models/marketplace';

const PAGE = 20;
/** One city's worth. Opening hours and offers are worked out here, so sorting happens in memory. */
const MAX = 500;
const RANGE_METRES = 20_000;

export const matches = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/** Illustrations travel as they are. Uploaded photos become a path on this API. */
export const photo = (key: string | null | undefined) =>
  !key ? null : key.startsWith('product/') ? `/v1/photos/${key}` : key;

export async function toCards(
  businesses: BusinessDoc[],
  near: CatalogQuery['near'],
  to?: string,
): Promise<BusinessCard[]> {
  const now = new Date();
  const [rules, opening, zones, promos] = await Promise.all([
    configAt('delivery'),
    configAt('opening'),
    Zone.find({ active: true }),
    Promotion.find({
      businessId: { $in: businesses.map((b) => b.id) },
      active: true,
      code: { $exists: false },
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }),
  ]);
  const fees = new Map(zones.map((z) => [z.estate, z.deliveryFee]));
  const place = placeAt(zones, near, to);
  return businesses.map((b) => {
    const at = b.location?.coordinates;
    const km = near && at ? distanceKm([near.lng, near.lat], at) : null;
    const from = 15 + Math.floor(km ?? 2) * 5;
    const reached = place && delivers(b) ? reach(rules, zones, b, place) : null;
    const offer = promos.find((p) => p.businessId === b.id);
    const state = availabilityOf(b, opening, now);
    return {
      id: String(b.id),
      name: b.name,
      category: b.category,
      subcategories: b.subcategories,
      estate: b.estate,
      landmark: b.landmark,
      rating: b.rating == null ? null : Math.round(b.rating * 10) / 10,
      ratingCount: b.ratingCount,
      distanceKm: km,
      minutes: { from, to: from + 10 },
      deliveryFee: reached?.ok
        ? reached.charge.fee
        : (deliveryPrice(rules, { km: km ?? 0, zoneFee: fees.get(b.estate) ?? 0 })?.fee ?? 0),
      minOrder: b.minOrder,
      openNow: state.accepting,
      status: state.status,
      opens: state.opens,
      delivers: place ? Boolean(reached?.ok) : null,
      offer: offer ? offer.name : null,
      cover: photo(b.cover),
    };
  });
}

/** `review` picks between the real marketplace and the one store reviewers see. */
export async function searchBusinesses(query: CatalogQuery, review: boolean) {
  const rule = await restrictedNow();
  const filter: Filter<typeof businesses> = {
    status: 'active',
    review,
    $and: [
      shopsShown(rule),
      ...(query.fulfilment === 'pickup' ? [{ $sql: sql`'pickup' = any(${businesses.deliveryModes})` }] : []),
    ],
  };
  if (query.subcategory) filter.subcategories = query.subcategory;
  if (query.category) filter.category = query.category;
  const at = query.near && ([query.near.lng, query.near.lat] as const);
  if (at) filter.$sql = within(businesses.location, at, query.within ? query.within * 1000 : RANGE_METRES);
  if (query.q) {
    const pattern = matches(query.q);
    const selling = await Product.distinct('businessId', {
      name: pattern,
      available: true,
      ...productsShown(rule),
    });
    filter.$or = [{ name: pattern }, { id: { $in: selling } }];
  }
  const found = Business.find(filter).limit(MAX);
  const listed = await (at ? found.nearest('location', at) : found);
  const featured = new Set(listed.flatMap((b) => ((b.featuredUntil ?? 0) > new Date() ? b.id : [])));
  let cards = await toCards(listed, query.near, query.to);
  // Nobody is shown a shop that can't bring anything to where they are.
  if (query.fulfilment === 'delivery') cards = cards.filter((c) => c.delivers !== false);
  if (query.open === 'true') cards = cards.filter((c) => c.openNow);
  if (query.offers === 'true') cards = cards.filter((c) => c.offer);

  const far = (c: BusinessCard) => c.distanceKm ?? Infinity;
  const by: Record<CatalogQuery['sort'], (a: BusinessCard, b: BusinessCard) => number> = {
    nearest: (a, b) => far(a) - far(b),
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
    fastest: (a, b) => a.minutes.from - b.minutes.from,
    recommended: (a, b) =>
      Number(b.openNow) - Number(a.openNow) ||
      Number(featured.has(b.id)) - Number(featured.has(a.id)) ||
      (b.rating ?? 0) - (a.rating ?? 0),
  };
  // Name last, so pages never repeat or skip a business.
  cards.sort((a, b) => by[query.sort](a, b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const start = (query.page - 1) * PAGE;
  return {
    businesses: cards.slice(start, start + PAGE),
    total: cards.length,
    nextPage: cards.length > start + PAGE ? query.page + 1 : null,
  };
}

/** Where and when a shop delivers, and what it does about returns. */
export const serviceOf = (b: BusinessDoc) => ({
  radiusKm: b.radiusKm ?? null,
  areas: b.areas,
  deliveryHours:
    b.deliveryHours?.from && b.deliveryHours.to
      ? { from: b.deliveryHours.from, to: b.deliveryHours.to }
      : null,
  returnsPolicy: b.returnsPolicy ?? null,
});

export async function storefront(business: BusinessDoc, near?: CatalogQuery['near'], to?: string) {
  const now = new Date();
  const rule = await restrictedNow();
  const [[card], promos, sections] = await Promise.all([
    toCards([business], near, to),
    Promotion.find({
      businessId: business.id,
      active: true,
      code: { $exists: false },
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }),
    Product.distinct('section', { businessId: business.id, available: true, ...productsShown(rule) }),
  ]);
  return {
    ...card!,
    hours: hoursForCustomer(business, await configAt('opening'), now),
    opensAt: business.opensAt,
    closesAt: business.closesAt,
    deliveryModes: business.deliveryModes,
    offers: promos.map((p) => p.name),
    ...serviceOf(business),
    sections,
  };
}
