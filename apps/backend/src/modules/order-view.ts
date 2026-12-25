import type { orderAddress, orderItem } from '@kiosk/validation';
import type { z } from 'zod';
import type { OrderDoc } from '../models/marketplace';

export const toItems = (o: OrderDoc): z.input<typeof orderItem>[] =>
  o.items.map((i) => ({
    productId: String(i.productId),
    name: i.name,
    variant: i.variant ?? null,
    addons: i.addons,
    note: i.note ?? null,
    measurements: i.measurements ?? [],
    madeToOrder: i.madeToOrder ?? false,
    qty: i.qty,
    unitPrice: i.unitPrice,
  }));

/** Landmark and building are blank once a deleted customer's data has been purged. */
export const toOrderAddress = (o: OrderDoc): z.input<typeof orderAddress> | null =>
  o.address
    ? {
        label: o.address.label ?? '',
        estate: o.address.estate ?? '',
        landmark: o.address.landmark ?? '',
        building: o.address.building ?? '',
        city: o.address.city ?? null,
        street: o.address.street ?? null,
        house: o.address.house ?? null,
        directions: o.address.directions ?? null,
        phone: o.address.phone ?? null,
      }
    : null;
