import type { z } from 'zod';
import type { receiptResponse } from '@kiosk/validation';
import { Business, type OrderDoc } from '../models/marketplace';
import { Payment, Refund } from '../models/payments';

/** A receipt says "paid" only from what the server confirmed: a payment, or cash that was handed over. */
export async function receiptOf(order: OrderDoc): Promise<z.input<typeof receiptResponse>> {
  const [business, payment, refunds] = await Promise.all([
    Business.findById(order.businessId).orFail(),
    Payment.findOne({ orderId: order.id, status: 'confirmed' }).sort({ createdAt: 1 }),
    Refund.find({ orderId: order.id }).sort({ createdAt: 1 }),
  ]);
  const settled = order.paymentStatus === 'paid' || order.paymentStatus === 'refunded';
  return {
    number: order.number,
    placedAt: order.createdAt.toISOString(),
    finishedAt: order.deliveredAt?.toISOString() ?? null,
    business: { name: business.name, estate: business.estate },
    items: order.items.map((i) => ({
      name: [i.name, i.variant, ...i.addons.map((a) => a.label)].filter(Boolean).join(' · '),
      qty: i.qty,
      unitPrice: i.unitPrice,
      total: i.unitPrice * i.qty,
    })),
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    serviceFee: order.serviceFee,
    discount: order.discount,
    credit: order.credit,
    total: order.total,
    paid: {
      method: order.paymentMethod,
      status: settled ? (order.paymentStatus as 'paid' | 'refunded') : 'not_paid',
      receipt: payment?.mpesaReceipt ?? null,
      at: settled ? ((payment?.verifiedAt ?? order.deliveredAt)?.toISOString() ?? null) : null,
    },
    refunds: refunds.map((r) => ({ amount: r.amount, status: r.status, at: r.createdAt.toISOString() })),
  };
}
