import type { STOCK_REASONS } from '@kiosk/shared-types';
import { type Tx } from '../db';
import { ApiError } from '../http/errors';
import { StockMove } from '../models/commerce';
import { Product, type ProductDoc, type Variant } from '../models/marketplace';

interface Change {
  productId: string;
  businessId: string;
  /** The size and colour, for a product that counts each one. */
  variant?: string | undefined;
  change: number;
  reason: (typeof STOCK_REASONS)[number] | 'order' | 'counter';
  by: string;
}

/** Whether each size has a count of its own. */
export const countsEach = (p: Pick<ProductDoc, 'variants'>) => p.variants.some((v) => v.stock !== undefined);
/** Something made after it is ordered never runs out. */
export const inStock = (p: ProductDoc, v?: Variant) => Boolean(p.makeDays) || (v?.stock ?? p.stock) > 0;

/** The stock a new product starts with. */
export async function openStock(
  move: Pick<Change, 'productId' | 'businessId' | 'by'>,
  stock: number,
  session: Tx,
): Promise<void> {
  if (stock)
    await StockMove.create([{ ...move, change: stock, balance: stock, reason: 'restock' }], { session });
}

export const totalOf = (variants: Variant[]) => variants.reduce((n, v) => n + (v.stock ?? 0), 0);
/** Adding or taking away a size changes how many there are, and that is written down like any other change. */
export async function recount(
  { id: productId, businessId, stock: before }: ProductDoc,
  variants: Variant[],
  by: string,
  session: Tx,
): Promise<number> {
  const stock = countsEach({ variants }) ? totalOf(variants) : before;
  if (stock !== before)
    await StockMove.create(
      { productId, businessId, change: stock - before, balance: stock, reason: 'adjustment', by },
      { session },
    );
  return stock;
}

/** Changes stock and logs it. The product stays locked until the transaction ends, so two sales can't share the last one. */
export async function moveStock({ change, variant, ...move }: Change, session: Tx): Promise<number> {
  const product = await Product.findOne({ id: move.productId, businessId: move.businessId })
    .session(session)
    .forUpdate();
  if (!product) throw new ApiError(404, 'NOT_FOUND', 'Product not found.');
  const each = countsEach(product);
  const size = each ? product.variants.find((v) => v.label === variant) : undefined;
  if (each && !size) {
    // A size the shop has since removed has no stock to return to.
    if (change > 0 && variant) return product.stock;
    throw new ApiError(400, 'NO_SIZE', `Choose a size for ${product.name}.`);
  }
  const has = size ? (size.stock ?? 0) : product.stock;
  const name = size ? `${product.name}, ${size.label}` : product.name;
  if (has + change < 0)
    throw new ApiError(
      409,
      'OUT_OF_STOCK',
      has ? `Only ${has} left of ${name}.` : `${name} is out of stock.`,
    );
  if (size) size.stock = has + change;
  const stock = product.stock + change;
  await Product.updateOne(
    { id: product.id },
    { $set: { stock, ...(size && { variants: product.variants }) } },
    { session },
  );
  await StockMove.create([{ ...move, change, balance: stock, ...(size && { variant: size.label }) }], {
    session,
  });
  return stock;
}
