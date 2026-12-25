import { deliveryPrice, distanceKm, isWithinHours, type DeliveryPrice } from '@kiosk/utilities';
import type { ConfigOf } from '@kiosk/validation';
import type { BusinessDoc } from '../models/marketplace';
import type { ZoneDoc } from '../models/commerce';
import { centreOf } from './zones';

export interface Place {
  /** The neighbourhood, when it is known by name. */
  estate?: string | undefined;
  at: readonly number[];
}
export type Reach =
  | { ok: true; km: number; charge: DeliveryPrice }
  | { ok: false; code: 'NO_DELIVERY' | 'OUT_OF_AREA' | 'TOO_FAR'; km?: number };

type Shop = Pick<BusinessDoc, 'estate' | 'location' | 'radiusKm' | 'areas'>;
/**
 * Whether a shop's deliveries reach a place, and what one costs. The list of shops and the checkout both ask here, so a
 * customer isn't shown a shop that would then refuse the order. `zones` are the active ones only.
 */
export function reach(rules: ConfigOf<'delivery'>, zones: ZoneDoc[], shop: Shop, to: Place): Reach {
  const from = zones.find((z) => z.estate === shop.estate);
  if (!from || (to.estate && !zones.some((z) => z.estate === to.estate)))
    return { ok: false, code: 'NO_DELIVERY' };
  const km = distanceKm(shop.location?.coordinates ?? centreOf(from), to.at);
  if (
    (shop.radiusKm !== undefined && km > shop.radiusKm) ||
    (shop.areas.length && to.estate && !shop.areas.includes(to.estate))
  )
    return { ok: false, code: 'OUT_OF_AREA', km };
  const charge = deliveryPrice(rules, {
    km,
    from: shop.estate,
    to: to.estate,
    zoneFee: from.deliveryFee,
  });
  return charge ? { ok: true, km, charge } : { ok: false, code: 'TOO_FAR', km };
}

/** The place someone is looking from. Without a name, it is the neighbourhood whose middle is closest. */
export function placeAt(
  zones: ZoneDoc[],
  near: { lng: number; lat: number } | undefined,
  estate: string | undefined,
): Place | undefined {
  const named = zones.find((z) => z.estate === estate);
  if (!near) return estate ? { estate, at: named ? centreOf(named) : [0, 0] } : undefined;
  const at = [near.lng, near.lat];
  const closest = [...zones].sort((a, b) => distanceKm(at, centreOf(a)) - distanceKm(at, centreOf(b)))[0];
  return { estate: estate ?? closest?.estate, at };
}

export const deliversAt = (shop: Pick<BusinessDoc, 'deliveryHours'>, at: Date): boolean =>
  !shop.deliveryHours?.from ||
  !shop.deliveryHours.to ||
  isWithinHours(shop.deliveryHours.from, shop.deliveryHours.to, at);
/** Whether the shop delivers at all, rather than only being collected from. */
export const delivers = (shop: Pick<BusinessDoc, 'deliveryModes'>) =>
  shop.deliveryModes.some((m) => m !== 'pickup');
