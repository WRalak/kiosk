import type { shortage } from '@kiosk/validation';
import type { z } from 'zod';
import type { Tx } from '../db';
import { Product, type OrderDoc } from '../models/marketplace';
import { Shortage, type ShortageDoc } from '../models/trust';
import { photo } from './catalog';

/**
 * What a shop turned out not to have. The order itself is never rewritten: what was ordered, what it cost and the
 * commission stay as they were agreed. These rows say what is different, and only the customer can agree to it.
 */
export const shortagesOf = async (orderId: string, session?: Tx): Promise<ShortageDoc[]> =>
  Shortage.find({ orderId, status: { $ne: 'withdrawn' } }, session ? { session } : {}).sort({ line: 1 });

/** What the customer pays less. */
export const offOf = (missing: Pick<ShortageDoc, 'off'>[]): number =>
  missing.reduce((sum, m) => sum + m.off, 0);

type Item = Pick<OrderDoc['items'][number], 'productId' | 'name' | 'variant' | 'qty' | 'madeToOrder'>;
const listed = (order: Pick<OrderDoc, 'items'>, missing: ShortageDoc[], gone: ShortageDoc['status'][]) => {
  const items: Item[] = order.items
    .map(({ productId, name, variant, qty, madeToOrder }, line) => ({
      productId,
      name,
      variant,
      madeToOrder,
      qty:
        qty -
        missing.filter((m) => m.line === line && gone.includes(m.status)).reduce((n, m) => n + m.qty, 0),
    }))
    .filter((i) => i.qty > 0);
  for (const m of missing)
    if (m.status === 'swapped' && m.offerId)
      items.push({
        productId: m.offerId,
        name: m.offerName!,
        variant: undefined,
        qty: m.qty,
        madeToOrder: undefined,
      });
  return items;
};
/** What is in the bag, once the customer has decided. */
export const itemsNow = (order: Pick<OrderDoc, 'items'>, missing: ShortageDoc[]): Item[] =>
  listed(order, missing, ['left_out', 'swapped']);
/** What goes back on the shelf when an order is stopped. Something the shop never had can't go back. */
export const itemsToReturn = (order: Pick<OrderDoc, 'items'>, missing: ShortageDoc[]): Item[] =>
  listed(order, missing, ['asked', 'left_out', 'swapped', 'cancelled']);

export async function toShortages(
  orderId: string,
): Promise<{ shortages: z.input<typeof shortage>[]; off: number }> {
  const missing = await shortagesOf(orderId);
  const offered = missing.flatMap((m) => m.offerId ?? []);
  const products = offered.length ? await Product.find({ id: { $in: offered } }) : [];
  return {
    off: offOf(missing),
    shortages: missing.map((m) => ({
      id: m.id,
      line: m.line,
      name: m.name,
      qty: m.qty,
      offer: m.offerId
        ? {
            name: m.offerName!,
            price: m.offerPrice!,
            image: photo(products.find((p) => p.id === m.offerId)?.images[0]),
          }
        : null,
      offLeft: m.offLeft,
      offSwapped: m.offSwapped ?? null,
      status: m.status,
    })),
  };
}
