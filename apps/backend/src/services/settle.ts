import { formatMoney, percentOf } from '@kiosk/utilities';
import { type Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import { Order, Rider, type OrderDoc } from '../models/marketplace';
import { Refund, type RefundDoc } from '../models/payments';
import { configAt } from './config';
import { lockPayee, post, type Posting } from './ledger';
import { rewardOrder, takeBackPoints } from './rewards';
import { offOf, shortagesOf } from './shortages';

const fundedBy = (order: OrderDoc, funder: 'business' | 'kiosk') =>
  order.promotions.reduce((sum, p) => sum + (p.funder === funder ? p.amount : 0), 0);

/** One place for how an order's money is shared. Dashboards, statements and the ledger all use it. */
export function split(order: OrderDoc) {
  const businessDiscount = fundedBy(order, 'business');
  const kioskDiscount = fundedBy(order, 'kiosk');
  const commissionable = order.subtotal - businessDiscount;
  const ownDelivery = order.deliveryMode === 'own_staff' ? order.deliveryFee : 0;
  return {
    productSales: order.subtotal,
    businessDiscount,
    kioskDiscount,
    commissionable,
    commission: order.commission,
    /** A business delivering with its own staff keeps the delivery fee. */
    ownDelivery,
    kioskDelivery: order.deliveryFee - ownDelivery,
    serviceFee: order.serviceFee,
    businessNet: commissionable - order.commission + ownDelivery,
  };
}

/** Changes a rider's cash and the ledger together. */
export async function moveRiderCash(riderId: string, change: number, session: Tx) {
  const moved = await Rider.updateOne(
    { id: riderId, ...(change < 0 && { cashInHand: { $gte: -change } }) },
    { $inc: { cashInHand: change } },
    { session },
  );
  if (!moved.matchedCount)
    throw new ApiError(409, 'CASH_CHANGED', 'That is more cash than this rider is holding.');
}

/** Shares out a delivered order's money. Runs in the transaction that marks it delivered. */
export async function settleOrder(order: OrderDoc, session: Tx): Promise<void> {
  const s = split(order);
  const { businessId, customerId: accountId } = order;
  const riderId = order.riderId ?? undefined;
  const inApp = order.paymentMethod !== 'cash';
  const byRider = !inApp && order.deliveryMode === 'kiosk_rider';
  const base = { orderId: order.id, reference: order.number, simulated: order.review };
  const rows: Posting[] = [
    {
      ...base,
      key: `money:${order.id}`,
      type: 'customer_payment',
      // Cash taken by the business's own staff stays with it, so it comes off what KIOSK owes them.
      debit: inApp ? 'customer_deposits' : byRider ? 'rider_cash' : 'business_payable',
      credit: 'order_clearing',
      amount: order.total,
      accountId,
      ...(byRider ? { riderId } : { businessId }),
    },
    {
      ...base,
      key: `promo:${order.id}`,
      type: 'promotion',
      debit: 'promotion_cost',
      credit: 'order_clearing',
      amount: s.kioskDiscount,
      businessId,
    },
    {
      ...base,
      key: `credit:${order.id}`,
      type: 'credit_used',
      debit: 'customer_credit',
      credit: 'order_clearing',
      amount: order.credit,
      accountId,
    },
    {
      ...base,
      key: `sale:${order.id}`,
      type: 'sale',
      debit: 'order_clearing',
      credit: 'business_payable',
      amount: s.commissionable + s.ownDelivery,
      businessId,
      meta: { businessDiscount: s.businessDiscount, ownDelivery: s.ownDelivery },
    },
    {
      ...base,
      key: `commission:${order.id}`,
      type: 'commission',
      debit: 'business_payable',
      credit: 'commission_revenue',
      amount: s.commission,
      businessId,
      meta: { pct: order.commissionPct, on: s.commissionable },
    },
    {
      ...base,
      key: `delivery:${order.id}`,
      type: 'delivery_fee',
      debit: 'order_clearing',
      credit: 'delivery_revenue',
      amount: s.kioskDelivery,
      businessId,
      riderId,
    },
    {
      ...base,
      key: `service:${order.id}`,
      type: 'service_fee',
      debit: 'order_clearing',
      credit: 'service_fee_revenue',
      amount: s.serviceFee,
      businessId,
    },
  ];
  await lockPayee(businessId, session);
  await post(rows, 'system:orders', session);
  if (byRider && riderId) {
    await lockPayee(riderId, session);
    if (order.total) await moveRiderCash(riderId, order.total, session);
  }
  await rewardOrder(order, session);
}

/** The shop gives back its share of goods it never sent, KIOSK gives back the commission on them and keeps its own code. */
function leftOutRows(
  order: OrderDoc,
  refund: Pick<RefundDoc, 'id' | 'amount' | 'businessPart' | 'commissionBack'>,
) {
  const { amount, businessPart, commissionBack } = refund;
  const fromBusiness = businessPart - commissionBack;
  const toCustomer = Math.min(amount, fromBusiness);
  const base = {
    type: 'refund' as const,
    orderId: order.id,
    accountId: order.customerId,
    businessId: order.businessId,
    reference: order.number,
    simulated: order.review,
  };
  const row = (key: string, debit: Posting['debit'], credit: Posting['credit'], sum: number): Posting => ({
    ...base,
    key: `refund:${refund.id}:${key}`,
    debit,
    credit,
    amount: sum,
  });
  return [
    row('business', 'business_payable', 'refunds_payable', toCustomer),
    row('commission', 'commission_revenue', 'refunds_payable', amount - toCustomer),
    row('code', 'business_payable', 'promotion_cost', fromBusiness - toCustomer),
    row('code-commission', 'commission_revenue', 'promotion_cost', commissionBack - (amount - toCustomer)),
  ];
}

/**
 * Money for what was missing, once the rest has arrived. With cash the customer simply paid less, so it is settled here.
 * Money that was paid in the app goes back as a refund that staff approve and send, like any other.
 */
export async function settleShortages(order: OrderDoc, session: Tx): Promise<void> {
  const missing = (await shortagesOf(order.id, session)).filter((m) =>
    ['left_out', 'swapped'].includes(m.status),
  );
  const goods = missing.reduce(
    (n, m) => n + m.qty * (m.unitPrice - (m.status === 'swapped' ? m.offerPrice! : 0)),
    0,
  );
  if (!goods) return;
  const { commissionable, commission } = split(order);
  const amount = offOf(missing);
  const businessPart = Math.max(amount, Math.floor((goods * commissionable) / order.subtotal));
  const commissionBack = commission - percentOf(commissionable - businessPart, order.commissionPct);
  const now = order.paymentMethod === 'cash' || amount === 0;
  const refund = await Refund.create(
    {
      orderId: order.id,
      kind: 'left_out',
      amount,
      reason: `Not in stock: ${missing.map((m) => `${m.qty} × ${m.name}`).join(', ')}`,
      borneBy: 'business',
      businessPart,
      commissionBack,
      status: now ? 'paid' : 'requested',
    },
    { session },
  );
  if (!now) return;
  await lockPayee(order.businessId, session);
  const byRider = order.deliveryMode === 'kiosk_rider' && order.riderId;
  await post(
    [
      ...leftOutRows(order, refund),
      {
        key: `refund:${refund.id}:kept`,
        type: 'refund',
        debit: 'refunds_payable',
        credit: byRider ? 'rider_cash' : 'business_payable',
        amount,
        orderId: order.id,
        accountId: order.customerId,
        ...(byRider ? { riderId: byRider } : { businessId: order.businessId }),
        reference: order.number,
        simulated: order.review,
      },
    ],
    'system:orders',
    session,
  );
  if (byRider && amount) await moveRiderCash(byRider, -amount, session);
  await takeBackPoints(order, amount, session);
}

export async function refundable(
  order: OrderDoc,
  serviceFeeRefundable: boolean,
  session: Tx,
): Promise<number> {
  const earlier = await Refund.find({
    orderId: order.id,
    kind: { $ne: 'overpayment' },
    status: { $ne: 'declined' },
  }).session(session);
  const keep = order.status === 'delivered' && !serviceFeeRefundable ? order.serviceFee : 0;
  return Math.max(0, order.total - keep) - earlier.reduce((sum, r) => sum + r.amount, 0);
}

/** Opens a request for money back on a delivered order. Nothing moves until someone with that permission agrees. */
export async function askRefund(order: OrderDoc, amount: number, reason: string, askedBy?: string) {
  const rules = await configAt('refunds');
  if (order.status !== 'delivered')
    throw new ApiError(409, 'NOT_DELIVERED', 'Money can be asked back once the order has arrived.');
  const deliveredAt = order.deliveredAt ?? order.updatedAt;
  if (Date.now() - deliveredAt.getTime() > rules.windowDays * 86_400_000)
    throw new ApiError(409, 'TOO_LATE', `Refunds can be asked for within ${rules.windowDays} days.`);
  return async (session: Tx) => {
    // Counting on the order makes two requests at once take turns, so together they can't pass the total.
    const paid = await Order.updateOne(
      { id: order.id, paymentStatus: 'paid' },
      { $inc: { refundRequests: 1 } },
      { session },
    );
    if (!paid.matchedCount) throw new ApiError(409, 'NOT_PAID', 'This order hasn’t been paid.');
    const left = await refundable(order, rules.serviceFeeRefundable, session);
    if (amount > left)
      throw new ApiError(
        409,
        'TOO_MUCH',
        left > 0
          ? `Up to ${formatMoney(left)} can be asked for.`
          : 'A refund for this order is already in progress.',
      );
    return Refund.create({ orderId: order.id, amount, reason, ...(askedBy && { askedBy }) }, { session });
  };
}

/**
 * Works out who carries a refund and books it as owed to the customer. A business gives back its share of
 * the goods and KIOSK gives back the commission it took on them; anything else is KIOSK's loss.
 */
export async function approveRefund(
  refundId: string | string,
  choice: { borneBy: 'business' | 'kiosk'; amount?: number | undefined },
  decidedBy: { id: string; email: string },
  session: Tx,
) {
  const refund = await Refund.findOne({ id: refundId, status: 'requested' }).session(session);
  if (!refund) {
    if (await Refund.exists({ id: refundId })) throw new ApiError(409, 'ALREADY_DECIDED', 'Already decided.');
    throw notFound('Refund not found.');
  }
  const order = await Order.findById(refund.orderId).session(session).orFail();
  const complaint = refund.kind === 'complaint';
  const leftOut = refund.kind === 'left_out';
  const amount = choice.amount ?? refund.amount;
  if (amount > refund.amount) throw new ApiError(400, 'TOO_MUCH', 'That is more than was asked for.');
  if (!complaint && amount !== refund.amount)
    throw new ApiError(400, 'FULL_ONLY', 'Nothing was delivered for this money, so all of it goes back.');

  let { businessPart, commissionBack } = refund;
  const common = {
    type: 'refund' as const,
    credit: 'refunds_payable' as const,
    orderId: order.id,
    accountId: order.customerId,
    reference: order.number,
    simulated: order.review,
  };
  const rows: Posting[] = [];
  if (leftOut) {
    await lockPayee(order.businessId, session);
    rows.push(...leftOutRows(order, refund));
  } else if (!complaint)
    rows.push({ ...common, key: `refund:${refund.id}`, debit: 'customer_deposits', amount });
  else {
    if (choice.borneBy === 'business') {
      const goods = split(order).commissionable;
      const earlier = await Refund.find(
        {
          orderId: order.id,
          status: { $in: ['approved', 'paid'] },
        },
        { session },
      );
      const left = goods - earlier.reduce((sum, r) => sum + r.businessPart, 0);
      businessPart = Math.min(amount, Math.max(0, left));
      commissionBack =
        percentOf(left, order.commissionPct) - percentOf(left - businessPart, order.commissionPct);
      await lockPayee(order.businessId, session);
    }
    const { businessId } = order;
    rows.push(
      {
        ...common,
        key: `refund:${refund.id}:business`,
        debit: 'business_payable',
        amount: businessPart - commissionBack,
        businessId,
      },
      {
        ...common,
        key: `refund:${refund.id}:commission`,
        debit: 'commission_revenue',
        amount: commissionBack,
        businessId,
      },
      { ...common, key: `refund:${refund.id}:loss`, debit: 'refund_loss', amount: amount - businessPart },
    );
  }
  await post(rows, decidedBy.email, session);
  const changes = {
    status: 'approved' as const,
    amount,
    decidedBy: decidedBy.id,
    ...(complaint && { borneBy: choice.borneBy }),
    businessPart,
    commissionBack,
  };
  const decided = await Refund.findOneAndUpdate({ id: refund.id }, { $set: changes }, { session }).orFail();
  if (complaint || leftOut) await takeBackPoints(order, amount, session);
  const everything = (
    await Refund.find({
      orderId: order.id,
      status: { $in: ['approved', 'paid'] },
      kind: { $ne: 'overpayment' },
    }).session(session)
  ).reduce((sum, r) => sum + r.amount, 0);
  if (everything >= order.total)
    await Order.updateOne({ id: order.id }, { $set: { paymentStatus: 'refunded' } }, { session });
  return { refund: decided, order };
}
