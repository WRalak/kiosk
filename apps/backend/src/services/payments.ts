import { CLOSED_ORDER_STATUSES, MPESA_WAIT_SECONDS } from '@kiosk/shared-types';
import { percentOf } from '@kiosk/utilities';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import type { AccountDoc } from '../models/identity';
import { Order, Rider, type OrderDoc } from '../models/marketplace';
import { Payment, Refund, type PaymentDoc } from '../models/payments';
import { PushRefused, simulator, type Mpesa } from './mpesa';
import { configAt } from './config';
import { orderArrived, paymentArrived } from './events';
import { lockPayee, post } from './ledger';
import { UNMATCHED } from './payouts';
import { moveRiderCash } from './settle';
import { checkCash, closeOrder, isReviewer } from './orders';
import { beat } from './monitor';
import { consume } from './rate-limit';

const MINUTE = 60_000;
/** How often one payment may be checked with Safaricom while the app is polling. */
const CHECK_EVERY = 5_000;
const SWEEP_AFTER = 2 * MINUTE;
const EXPIRE_AFTER = 10 * MINUTE;
const CANCEL_UNPAID_AFTER = 30 * MINUTE;
/** The longest a push request can take, with room to spare. */
const PUSH_GRACE = 2 * MINUTE;

const MESSAGES: Record<string, string> = {
  '1': 'There wasn’t enough money in the M-Pesa account.',
  '1032': 'The M-Pesa prompt was cancelled.',
  '1037': 'The M-Pesa prompt wasn’t answered in time.',
  '2001': 'The M-Pesa PIN was wrong.',
};
export const failureMessage = (p: PaymentDoc | null): string | null =>
  p?.status === 'failed'
    ? (MESSAGES[p.resultCode ?? ''] ?? 'The payment didn’t go through.')
    : p?.status === 'expired'
      ? 'We didn’t hear back from M-Pesa.'
      : null;

function providerFor(deps: Deps, payment: { simulated: boolean }): Mpesa {
  if (payment.simulated) return simulator;
  if (!deps.mpesa) throw new Error('Daraja is not configured');
  return deps.mpesa;
}

/** Reviewers never move real money; nor does an environment without Daraja, which production can't be. */
const isSimulated = (deps: Deps, phone: string) => isReviewer(deps, phone) || !deps.mpesa;

/**
 * Asks Safaricom about a payment and records the answer. This is the only way a payment is confirmed:
 * callbacks, polling, retries and the sweeper all come through here.
 */
export async function checkPayment(deps: Deps, payment: PaymentDoc): Promise<PaymentDoc> {
  if (payment.status === 'confirmed' || payment.status === 'failed') return payment;
  await Payment.updateOne({ _id: payment._id }, { $set: { lastCheckedAt: new Date() } });
  const result = await providerFor(deps, payment).query(payment.checkoutRequestId);
  if (result.state === 'confirmed') await confirm(deps, payment);
  else if (result.state === 'failed') await fail(payment, 'failed', result.code);
  return Payment.findById(payment._id).orFail();
}

/** Money is in the KIOSK Paybill. It belongs to the customer until the order is delivered. */
async function bookReceipt(payment: PaymentDoc, session: ClientSession): Promise<void> {
  const order = payment.orderId && (await Order.findById(payment.orderId).session(session));
  const { collectionPercent } = await configAt('costs');
  const base = {
    reference: payment.mpesaReceipt ?? payment.checkoutRequestId,
    orderId: order?._id,
    accountId: order?.customerId,
    simulated: order?.review ?? false,
  };
  await post(
    [
      {
        ...base,
        key: `payment:${payment._id}`,
        type: 'customer_payment',
        debit: 'mpesa',
        credit: order ? 'customer_deposits' : 'unmatched_receipts',
        amount: payment.amount,
      },
      {
        ...base,
        key: `payment-cost:${payment._id}`,
        type: 'processing_fee',
        debit: 'payment_cost',
        credit: 'mpesa',
        amount: percentOf(payment.amount, collectionPercent),
      },
    ],
    'system:payments',
    session,
  );
}

/** Cash a rider sent from their own M-Pesa. Anything over what they held is owed back to them. */
async function bookCashIn(payment: PaymentDoc, session: ClientSession): Promise<void> {
  const riderId = payment.riderId!;
  await lockPayee(riderId, session);
  const { cashInHand } = await Rider.findById(riderId).session(session).orFail();
  const cash = Math.min(cashInHand, payment.amount);
  if (cash) await moveRiderCash(riderId, -cash, session);
  const base = {
    type: 'cash_handed_in' as const,
    debit: 'mpesa' as const,
    riderId,
    reference: payment.checkoutRequestId,
  };
  await post(
    [
      { ...base, key: `cash-in:${payment._id}`, credit: 'rider_cash', amount: cash },
      {
        ...base,
        key: `cash-in-extra:${payment._id}`,
        credit: 'rider_payable',
        amount: payment.amount - cash,
      },
    ],
    'system:payments',
    session,
  );
}

export async function startCashIn(deps: Deps, account: AccountDoc, riderId: Types.ObjectId, amount: number) {
  await consume(`stk:${account._id}`, 10, 600);
  // Two taps together must not send two prompts.
  await consume(`cash-in:${riderId}`, 1, 5, 'There’s already a prompt on your phone.');
  const rider = await Rider.findById(riderId).orFail();
  if (amount > rider.cashInHand)
    throw new ApiError(409, 'TOO_MUCH', `You’re holding KSh ${rider.cashInHand}.`);
  if (await Payment.exists({ riderId, status: 'pending', createdAt: { $gt: new Date(Date.now() - MINUTE) } }))
    throw new ApiError(409, 'PROMPT_SENT', 'There’s already a prompt on your phone.');
  const simulated = isSimulated(deps, account.phone);
  const sent = await providerFor(deps, { simulated })
    .push({ phone: account.phone, amount, reference: 'CASH' })
    .catch(async (err: unknown) => {
      await deps.report('mpesa', err, { message: 'M-Pesa prompt failed' });
      throw new ApiError(502, 'MPESA_UNAVAILABLE', 'We couldn’t reach M-Pesa. Try again in a moment.');
    });
  return Payment.create({ riderId, phone: account.phone, amount, simulated, ...sent });
}

async function confirm(deps: Deps, { _id }: PaymentDoc): Promise<void> {
  let arrived: Types.ObjectId | undefined;
  await mongoose.connection.transaction(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id, status: { $ne: 'confirmed' } },
      { $set: { status: 'confirmed', verifiedAt: new Date(), resultCode: '0' } },
      { returnDocument: 'after', session },
    );
    // Already confirmed by a callback, a poll or the sweeper. Money without an order waits for staff.
    if (!payment) return;
    if (payment.riderId) return bookCashIn(payment, session);
    await bookReceipt(payment, session);
    if (!payment.orderId) return;
    const paid = await Order.updateOne(
      {
        _id: payment.orderId,
        status: { $nin: CLOSED_ORDER_STATUSES },
        paymentStatus: { $nin: ['paid', 'refunded'] },
      },
      { $set: { paymentStatus: 'paid', paymentMethod: 'mpesa' } },
      { session },
    );
    if (paid.modifiedCount === 1) {
      arrived = payment.orderId;
      return;
    }
    await Refund.create(
      [
        {
          orderId: payment.orderId,
          amount: payment.amount,
          reason: 'M-Pesa payment arrived after the order was paid or closed',
          kind: 'overpayment',
        },
      ],
      { session },
    );
    deps.logger.warn({ orderId: String(payment.orderId) }, 'Late or duplicate payment: refund opened');
  });
  await attachReceipt(deps, _id);
  if (!arrived) return;
  const order = await Order.findById(arrived).orFail();
  orderArrived(deps, order);
  paymentArrived(deps, order);
}

async function fail({ _id }: PaymentDoc, status: 'failed' | 'expired', resultCode?: string): Promise<void> {
  await mongoose.connection.transaction(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id, status: status === 'expired' ? 'pending' : { $in: ['pending', 'expired'] } },
      { $set: { status, ...(resultCode && { resultCode }) } },
      { session },
    );
    // An expired payment had already let go of its order.
    if (payment?.status !== 'pending' || !payment.orderId) return;
    await Order.updateOne(
      { _id: payment.orderId, paymentStatus: 'processing', paymentMethod: 'mpesa' },
      { $set: { paymentStatus: 'failed' } },
      { session },
    );
  });
}

const RECEIPT = /^[A-Z0-9]{8,14}$/;

const callbackBody = z.object({
  Body: z.object({
    stkCallback: z.object({
      CheckoutRequestID: z.string().min(1).max(100),
      ResultCode: z.union([z.string(), z.number()]).optional(),
      MerchantRequestID: z.string().max(100).optional(),
      CallbackMetadata: z
        .object({
          Item: z
            .array(z.object({ Name: z.string(), Value: z.union([z.string(), z.number()]).optional() }))
            .max(20),
        })
        .optional(),
    }),
  }),
});
type Callback = z.infer<typeof callbackBody>['Body']['stkCallback'];
const metadata = (callback: Callback, name: string) =>
  callback.CallbackMetadata?.Item.find((i) => i.Name === name)?.Value;

/** STK Query doesn't return the receipt, so it comes from the callback, once the payment is confirmed. */
async function attachReceipt(deps: Deps, paymentId: Types.ObjectId): Promise<void> {
  const payment = await Payment.findOne({
    _id: paymentId,
    status: 'confirmed',
    mpesaReceipt: { $exists: false },
  });
  const parsed = callbackBody.safeParse(payment?.rawCallback);
  if (!payment || !parsed.success) return;
  const { stkCallback } = parsed.data.Body;
  const receipt = String(metadata(stkCallback, 'MpesaReceiptNumber') ?? '');
  if (!RECEIPT.test(receipt)) return;
  if (Number(metadata(stkCallback, 'Amount')) !== payment.amount) {
    await deps.report('money', `Payment ${paymentId}`, {
      message: 'Callback amount differs from the payment; receipt ignored',
    });
    return;
  }
  try {
    await Payment.updateOne(
      { _id: paymentId, mpesaReceipt: { $exists: false } },
      { $set: { mpesaReceipt: receipt } },
    );
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    await deps.report('money', `Payment ${paymentId}`, {
      message: 'M-Pesa receipt already used by another payment',
    });
  }
}

/** A callback is only a hint to go and ask Safaricom. What it claims is never believed by itself. */
export async function handleCallback(deps: Deps, raw: unknown): Promise<void> {
  const parsed = callbackBody.safeParse(raw);
  if (!parsed.success) {
    deps.logger.warn('Ignored a malformed M-Pesa callback');
    return;
  }
  const { stkCallback } = parsed.data.Body;
  const checkoutRequestId = stkCallback.CheckoutRequestID;
  let payment = await Payment.findOne({ checkoutRequestId });
  // Reviewers' and test payments never have a real callback.
  if (payment?.simulated) return;

  if (!payment) {
    // A prompt we lost track of, for example when the push timed out. Record it only if the money is real.
    if (!deps.mpesa || (await deps.mpesa.query(checkoutRequestId)).state !== 'confirmed') {
      deps.logger.warn('Ignored a callback for an unknown payment');
      return;
    }
    const amount = Number(metadata(stkCallback, 'Amount'));
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    const phone = metadata(stkCallback, 'PhoneNumber');
    payment = await Payment.findOneAndUpdate(
      { checkoutRequestId },
      {
        $setOnInsert: {
          amount,
          ...(phone && { phone: String(phone) }),
          merchantRequestId: stkCallback.MerchantRequestID,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).orFail();
  }
  // Keep the first one only; repeats change nothing.
  await Payment.updateOne(
    { _id: payment._id, rawCallback: { $exists: false } },
    { $set: { rawCallback: parsed.data } },
  );
  // Safaricom once said this failed and now says it was paid. Ask again instead of losing the money.
  if (payment.status === 'failed' && String(stkCallback.ResultCode) === '0') {
    if ((await providerFor(deps, payment).query(checkoutRequestId)).state === 'confirmed') {
      await deps.report('money', `Payment ${payment._id}`, {
        message: 'M-Pesa confirmed a payment it had reported as failed',
      });
      await confirm(deps, payment);
    }
  } else await checkPayment(deps, payment);
  await attachReceipt(deps, payment._id);
}

const latest = (orderId: Types.ObjectId) => Payment.findOne({ orderId }).sort({ createdAt: -1, _id: -1 });

/** Settles whatever prompt is outstanding, so a new choice can't lead to paying twice. */
async function clearPending(deps: Deps, orderId: Types.ObjectId, allowWaiting: boolean): Promise<void> {
  let pending = await Payment.findOne({ orderId, status: 'pending' });
  if (!pending) return;
  pending = await checkPayment(deps, pending);
  if (pending.status === 'confirmed') throw new ApiError(409, 'ALREADY_PAID', 'This order has been paid.');
  if (pending.status !== 'pending') return;
  const wait = Math.ceil((pending.createdAt.getTime() + MPESA_WAIT_SECONDS * 1000 - Date.now()) / 1000);
  if (wait > 0 && !allowWaiting)
    throw new ApiError(
      409,
      'PROMPT_SENT',
      'There’s already a prompt on the phone. Answer it, or wait a minute.',
      {
        retryAfter: wait,
      },
    );
  await fail(pending, 'expired');
}

export async function startStk(
  deps: Deps,
  account: AccountDoc,
  orderId: Types.ObjectId,
  phone: string,
): Promise<void> {
  await consume(`stk:${account._id}`, 10, 600);
  await consume(`stk-phone:${phone}`, 10, 600);
  await clearPending(deps, orderId, false);

  // Taking the order first means two taps can't send two prompts.
  const order = await Order.findOneAndUpdate(
    {
      _id: orderId,
      customerId: account._id,
      status: { $nin: CLOSED_ORDER_STATUSES },
      paymentStatus: { $in: ['unpaid', 'failed'] },
      paymentMethod: 'mpesa',
    },
    { $set: { paymentStatus: 'processing', paymentStartedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!order) throw new ApiError(409, 'CANT_PAY', 'This order can’t be paid by M-Pesa right now.');

  const simulated = isSimulated(deps, account.phone);
  let sent;
  try {
    sent = await providerFor(deps, { simulated }).push({
      phone,
      amount: order.total,
      reference: order.number,
    });
  } catch (err) {
    await deps.report('mpesa', err, { message: 'M-Pesa prompt failed' });
    // If Safaricom never answered, the prompt may still be on its way. The sweeper frees the order
    // after a couple of minutes, and a payment that does arrive is recorded as unmatched.
    if (err instanceof PushRefused)
      await Order.updateOne(
        { _id: orderId, paymentStatus: 'processing' },
        { $set: { paymentStatus: 'failed' } },
      );
    throw new ApiError(502, 'MPESA_UNAVAILABLE', 'We couldn’t reach M-Pesa. Try again in a moment.');
  }
  await Payment.create({ orderId, phone, amount: order.total, simulated, ...sent });
}

export async function payWithCash(deps: Deps, account: AccountDoc, orderId: Types.ObjectId): Promise<void> {
  const order = await Order.findOne({ _id: orderId, customerId: account._id });
  if (order) await checkCash(await configAt('checkout'), account, order.total);
  await clearPending(deps, orderId, true);
  const changed = await Order.updateOne(
    {
      _id: orderId,
      customerId: account._id,
      status: { $nin: CLOSED_ORDER_STATUSES },
      paymentStatus: { $in: ['unpaid', 'failed'] },
    },
    { $set: { paymentMethod: 'cash', paymentStatus: 'unpaid' } },
  );
  if (!changed.matchedCount)
    throw new ApiError(409, 'CANT_SWITCH', 'This order can’t be changed to cash right now.');
  if (changed.modifiedCount) orderArrived(deps, await Order.findById(orderId).orFail());
}

/** What the payment screen polls. It asks Safaricom too, in case the callback never comes. */
export async function paymentStatus(deps: Deps, order: OrderDoc) {
  let payment = await latest(order._id);
  if (payment?.status === 'pending') {
    const due = new Date(Date.now() - CHECK_EVERY);
    const mine = await Payment.updateOne(
      {
        _id: payment._id,
        status: 'pending',
        $or: [{ lastCheckedAt: { $exists: false } }, { lastCheckedAt: { $lte: due } }],
      },
      { $set: { lastCheckedAt: new Date() } },
    );
    if (mine.modifiedCount)
      payment = await checkPayment(deps, payment).catch((err: unknown) => {
        deps.logger.warn({ err }, 'M-Pesa status check failed');
        return payment;
      });
  }
  const fresh = await Order.findById(order._id).orFail();
  const confirmed = await Payment.findOne({ orderId: order._id, status: 'confirmed' });
  return {
    orderId: String(order._id),
    paymentStatus: fresh.paymentStatus,
    paymentMethod: fresh.paymentMethod,
    amount: fresh.total,
    receipt: confirmed?.mpesaReceipt ?? null,
    message:
      fresh.paymentStatus === 'failed' ? (failureMessage(payment) ?? 'The payment didn’t go through.') : null,
    waitUntil:
      payment?.status === 'pending'
        ? new Date(payment.createdAt.getTime() + MPESA_WAIT_SECONDS * 1000).toISOString()
        : null,
    simulated: payment?.simulated ?? false,
  };
}

export async function simulateOutcome(deps: Deps, which: object, outcome: 'paid' | 'wrong_pin') {
  const payment = await Payment.findOneAndUpdate(
    { ...which, status: 'pending', simulated: true, simulatedOutcome: { $exists: false } },
    { $set: { simulatedOutcome: outcome } },
    { returnDocument: 'after' },
  );
  if (!payment) throw new ApiError(409, 'NO_TEST_PAYMENT', 'There’s no test payment waiting.');
  if (outcome === 'paid')
    await Payment.updateOne(
      { _id: payment._id },
      { $set: { mpesaReceipt: `SIM${String(payment._id).slice(-9).toUpperCase()}` } },
    );
  await checkPayment(deps, payment);
}

/** Catches lost callbacks, dead prompts and abandoned baskets. Safe to run on several servers at once. */
export async function sweepPayments(deps: Deps): Promise<void> {
  const now = Date.now();
  const before = (ms: number) => ({ $lte: new Date(now - ms) });

  const stuck = await Payment.find({ status: 'pending', createdAt: before(SWEEP_AFTER) }).limit(200);
  for (const payment of stuck) {
    try {
      const checked = await checkPayment(deps, payment);
      if (checked.status === 'pending' && now - checked.createdAt.getTime() > EXPIRE_AFTER)
        await fail(checked, 'expired');
    } catch (err) {
      await deps.report('mpesa', err, { message: 'Payment check failed' });
    }
  }

  // Orders left "processing" by a push that never came back, with no payment to follow up.
  const orphans = await Order.find({
    paymentStatus: 'processing',
    paymentStartedAt: before(PUSH_GRACE),
  }).limit(200);
  for (const order of orphans)
    if (!(await Payment.exists({ orderId: order._id, status: 'pending' })))
      await Order.updateOne(
        { _id: order._id, paymentStatus: 'processing', paymentStartedAt: order.paymentStartedAt! },
        { $set: { paymentStatus: 'failed' } },
      );

  const abandoned = await Order.find({
    status: 'pending',
    paymentMethod: 'mpesa',
    paymentStatus: { $in: ['unpaid', 'failed'] },
    createdAt: before(CANCEL_UNPAID_AFTER),
  }).limit(200);
  for (const order of abandoned)
    await mongoose.connection
      .transaction((session) =>
        closeOrder(
          { _id: order._id, paymentMethod: 'mpesa', paymentStatus: { $in: ['unpaid', 'failed'] } },
          ['pending'],
          'cancelled',
          order.customerId,
          'Not paid in time',
          session,
        ),
      )
      // Paid, or changed to cash, a moment ago.
      .catch((err: unknown) => {
        if (!(err instanceof ApiError)) deps.logger.error({ err }, 'Could not cancel an unpaid order');
      });
}

export function scheduleSweeper(deps: Deps): NodeJS.Timeout {
  let running = false;
  return setInterval(() => {
    if (running) return;
    running = true;
    sweepPayments(deps)
      .then(() => beat('payments'))
      .catch((err: unknown) => deps.report('job', err, { message: 'Payment sweep failed' }))
      .finally(() => (running = false));
  }, 30_000).unref();
}

/** Staff link money that arrived by itself to the order it was meant for. The amounts must agree exactly. */
export async function matchPayment(
  paymentId: string,
  number: string,
  actor: string,
  session: ClientSession,
): Promise<{ order: OrderDoc; payment: PaymentDoc }> {
  const found = await Order.findOne({ number }).session(session);
  if (!found) throw new ApiError(404, 'NOT_FOUND', 'There’s no order with that number.');
  const payment = await Payment.findOneAndUpdate(
    { _id: paymentId, ...UNMATCHED, amount: found.total },
    { $set: { orderId: found._id } },
    { session, returnDocument: 'after' },
  );
  if (!payment)
    throw new ApiError(
      409,
      'NO_MATCH',
      `The payment must be unmatched and exactly KSh ${found.total}. Otherwise send it back.`,
    );
  const order = await Order.findOneAndUpdate(
    {
      _id: found._id,
      status: { $nin: CLOSED_ORDER_STATUSES },
      paymentStatus: { $in: ['unpaid', 'failed', 'processing'] },
    },
    { $set: { paymentStatus: 'paid', paymentMethod: 'mpesa' } },
    { session, returnDocument: 'after' },
  );
  if (!order)
    throw new ApiError(409, 'ORDER_CLOSED', 'That order is already paid or closed. Send the money back.');
  await post(
    [
      {
        key: `match:${payment._id}`,
        type: 'customer_payment',
        debit: 'unmatched_receipts',
        credit: 'customer_deposits',
        amount: payment.amount,
        orderId: order._id,
        accountId: order.customerId,
        reference: payment.mpesaReceipt ?? payment.checkoutRequestId,
      },
    ],
    actor,
    session,
  );
  return { order, payment };
}
