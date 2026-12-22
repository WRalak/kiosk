import { isWithinHours, type BusinessCard, type CatalogQuery } from '@kiosk/shared';
import { Promotion, Zone } from '../models/commerce';
import { Business, Product, type BusinessDoc } from '../models/marketplace';

const PAGE = 20;
/** One city's worth. Opening hours and offers are worked out here, so sorting happens in memory. */
const MAX = 500;
const RANGE_METRES = 20_000;

export const matches = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

function distanceKm(from: { lng: number; lat: number }, business: BusinessDoc): number | null {
  const to = business.location?.coordinates;
  if (!to) return null;
  const rad = Math.PI / 180;
  const dLat = (to[1]! - from.lat) * rad;
  const dLng = (to[0]! - from.lng) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(from.lat * rad) * Math.cos(to[1]! * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export async function toCards(
  businesses: BusinessDoc[],
  near: CatalogQuery['near'],
): Promise<BusinessCard[]> {
  const now = new Date();
  const [zones, promos] = await Promise.all([
    Zone.find({ active: true }),
    Promotion.find({
      businessId: { $in: businesses.map((b) => b._id) },
      active: true,
      code: { $exists: false },
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }),
  ]);
  const fees = new Map(zones.map((z) => [z.estate, z.deliveryFee]));
  return businesses.map((b) => {
    const km = near ? distanceKm(near, b) : null;
    const from = 15 + Math.floor(km ?? 2) * 5;
    const offer = promos.find((p) => p.businessId?.equals(b._id));
    return {
      id: String(b._id),
      name: b.name,
      category: b.category,
      estate: b.estate,
      landmark: b.landmark,
      rating: b.rating == null ? null : Math.round(b.rating * 10) / 10,
      ratingCount: b.ratingCount,
      distanceKm: km,
      minutes: { from, to: from + 10 },
      deliveryFee: fees.get(b.estate) ?? 0,
      minOrder: b.minOrder,
      openNow: b.open && isWithinHours(b.opensAt, b.closesAt, now),
      offer: offer ? offer.name : null,
      cover: b.cover ?? null,
    };
  });
}

/** `review` picks between the real marketplace and the one store reviewers see. */
export async function searchBusinesses(query: CatalogQuery, review: boolean) {
  const filter: Record<string, unknown> = { status: 'active', review };
  if (query.category) filter.category = query.category;
  if (query.near)
    filter.location = {
      $nearSphere: {
        $geometry: { type: 'Point', coordinates: [query.near.lng, query.near.lat] },
        $maxDistance: query.within ? query.within * 1000 : RANGE_METRES,
      },
    };
  if (query.q) {
    const pattern = matches(query.q);
    const selling = await Product.distinct('businessId', { name: pattern, available: true });
    filter.$or = [{ name: pattern }, { _id: { $in: selling } }];
  }
  let cards = await toCards(await Business.find(filter).limit(MAX), query.near);
  if (query.open === 'true') cards = cards.filter((c) => c.openNow);
  if (query.offers === 'true') cards = cards.filter((c) => c.offer);

  const far = (c: BusinessCard) => c.distanceKm ?? Infinity;
  const by: Record<CatalogQuery['sort'], (a: BusinessCard, b: BusinessCard) => number> = {
    nearest: (a, b) => far(a) - far(b),
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
    fastest: (a, b) => a.minutes.from - b.minutes.from,
    recommended: (a, b) => Number(b.openNow) - Number(a.openNow) || (b.rating ?? 0) - (a.rating ?? 0),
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

export async function storefront(business: BusinessDoc, near?: CatalogQuery['near']) {
  const now = new Date();
  const [[card], promos, sections] = await Promise.all([
    toCards([business], near),
    Promotion.find({
      businessId: business._id,
      active: true,
      code: { $exists: false },
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }),
    Product.distinct('section', { businessId: business._id, available: true }),
  ]);
  return {
    ...card!,
    opensAt: business.opensAt,
    closesAt: business.closesAt,
    deliveryModes: business.deliveryModes,
    offers: promos.map((p) => p.name),
    sections,
  };
}
