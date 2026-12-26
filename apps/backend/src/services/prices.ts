import type { z } from 'zod';
import type { priceHistory } from '@kiosk/validation';
import type { Tx } from '../db';
import { Account } from '../models/identity';
import type { ProductDoc } from '../models/marketplace';
import { PriceChange } from '../models/trust';

type Prices = Pick<ProductDoc, 'price' | 'variants' | 'addons'> & { wasPrice?: number | null | undefined };
const named = (p: Prices) =>
  new Map<string, number>([
    ['Price', p.price],
    ...(p.wasPrice ? [['Price before the offer', p.wasPrice] as const] : []),
    ...p.variants.map((v) => [`Size: ${v.label}`, v.price] as const),
    ...p.addons.map((a) => [`Extra: ${a.label}`, a.price] as const),
  ]);

/** Writes down every price that changed, together with the change itself. Raised by half or more is marked. */
export async function notePrices(before: ProductDoc, after: Prices, by: string, session: Tx): Promise<void> {
  const [was, is] = [named(before), named(after)];
  for (const what of new Set([...was.keys(), ...is.keys()])) {
    const [from, to] = [was.get(what), is.get(what)];
    if (from === to) continue;
    await PriceChange.create(
      {
        businessId: before.businessId,
        productId: before.id,
        product: before.name,
        what,
        ...(from !== undefined && { before: from }),
        ...(to !== undefined && { after: to }),
        jump: Boolean(from && to && to >= from * 1.5),
        by,
      },
      { session },
    );
  }
}

export async function pricesOf(which: {
  businessId: string;
  productId?: string;
}): Promise<z.input<typeof priceHistory>> {
  const changes = await PriceChange.find(which).sort({ at: -1 }).limit(100);
  const people = await Account.find({ id: { $in: changes.map((c) => c.by) } }).select('name');
  return {
    changes: changes.map((c) => ({
      id: c.id,
      product: c.product,
      what: c.what,
      before: c.before ?? null,
      after: c.after ?? null,
      jump: c.jump,
      by: people.find((p) => p.id === c.by)?.name || 'Someone at the shop',
      at: c.at.toISOString(),
    })),
  };
}
