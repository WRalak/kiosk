import type { STOCK_REASONS } from '@kiosk/shared-types';
import type { ClientSession, Types } from 'mongoose';
import { ApiError } from '../http/errors';
import { StockMove } from '../models/commerce';
import { Product } from '../models/marketplace';

interface Change {
  productId: Types.ObjectId;
  businessId: Types.ObjectId;
  change: number;
  reason: (typeof STOCK_REASONS)[number] | 'order' | 'counter';
  by: Types.ObjectId;
}

/** The stock a new product starts with. */
export async function openStock(
  move: Pick<Change, 'productId' | 'businessId' | 'by'>,
  stock: number,
  session: ClientSession,
): Promise<void> {
  if (stock)
    await StockMove.create([{ ...move, change: stock, balance: stock, reason: 'restock' }], { session });
}

/** Changes stock and logs it. The filter, not an earlier read, is what keeps stock at 0 or above. */
export async function moveStock({ change, ...move }: Change, session: ClientSession): Promise<number> {
  const product = await Product.findOneAndUpdate(
    { _id: move.productId, businessId: move.businessId, ...(change < 0 && { stock: { $gte: -change } }) },
    { $inc: { stock: change } },
    { returnDocument: 'after', session },
  );
  if (!product) {
    const current = await Product.findOne({ _id: move.productId, businessId: move.businessId }).session(
      session,
    );
    if (!current) throw new ApiError(404, 'NOT_FOUND', 'Product not found.');
    throw new ApiError(
      409,
      'OUT_OF_STOCK',
      current.stock ? `Only ${current.stock} left of ${current.name}.` : `${current.name} is out of stock.`,
    );
  }
  await StockMove.create([{ ...move, change, balance: product.stock }], { session });
  return product.stock;
}
