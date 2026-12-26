import {
  CLOSED_ORDER_STATUSES,
  here,
  MPESA_WAIT_SECONDS,
  PAYMENT_LABELS,
  PROMPT_METHODS,
  type PaymentMethod,
  type PaymentProvider,
} from '@kiosk/shared-types';
import { percentOf, formatMoney } from '@kiosk/utilities';
import { z } from 'zod';
import { isDuplicate, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import type { AccountDoc } from '../models/identity';
import { Order, Rider, type OrderDoc } from '../models/marketplace';
import { Payment, Refund, type PaymentDoc } from '../models/payments';
import { PushRefused, simulator } from './mpesa';
import { gatewayFor, type Checked, type Gateway, type StartRequest } from './gateways';
import { acrossCountries, inCountry } from '../country';
import { checkMethod } from './orders';
import { inEachCountry } from './countries';
import { configAt } from './config';
import { orderArrived, paymentArrived } from './events';
import { lockPayee, post } from './ledger';
import { UNMATCHED } from './payouts';
import { moveRiderCash } from './settle';
import { checkStillOpen } from './hours';
import { cashForOthers, checkCashForOthers } from './recipients';
import { checkCash, closeOrder, isReviewer, NOT_THE_SHOP } from './orders';
import { beat } from './monitor';
import { closeUnanswered, tellMissed } from './order-sweep';
import { consume } from './rate-limit';

const MINUTE = 60_000;
/** How often one payment may be checked with its provider while the app is polling. */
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
      ? `We didn’t hear back from ${PAYMENT_LABELS[p.method]}.`
      : null;

const pretend: Gateway = { start: simulator.push, check: simulator.query };
function providerFor(deps: Deps, payment: { simulated: boolean; provider: PaymentProvider }): Gateway {
  if (payment.simulated) return pretend;
  const gateway = gatewayFor(deps, payment.provider);
  if (!gateway) throw new Error(`${payment.provider} is not configured`);
  return gateway;
}

/** Reviewers never move real money; nor does an environment without the provider, which production refuses. */
const isSimulated = (deps: Deps, phone: string, provider: PaymentProvider) =>
  isReviewer(deps, phone) || (!gatewayFor(deps, provider) && deps.env.KIOSK_ENV !== 'production');

/**
 * Asks the provider for money and keeps a record of having asked. Where KIOSK names the payment, the record comes
 * first: if the answer is lost, the payment is still followed up. Only a clear "no" ends it here.
 */
async function ask(
  gateway: Gateway,
  request: StartRequest,
  record: Partial<PaymentDoc> & { amount: number; simulated: boolean },
): Promise<PaymentDoc> {
  const id = gateway.newId?.(request.reference);
  if (!id) return Payment.create({ ...record, ...(await gateway.start(request)) });
  const payment = await Payment.create({ ...record, checkoutRequestId: id });
  try {
    const { checkoutUrl } = await gateway.start({ ...request, id });
    if (checkoutUrl) await Payment.updateOne({ id: payment.id }, { $set: { checkoutUrl } });
    return payment;
  } catch (err) {
    if (err instanceof PushRefused) await fail(payment, 'failed', 'REFUSED');
    throw err;
  }
}

/** What the provider says it took must be this payment, in this currency. Otherwise a person looks at it. */
async function agrees(deps: Deps, payment: PaymentDoc, paid: Checked & { state: 'confirmed' }) {
  if (
    (paid.amount === undefined || paid.amount === payment.amount) &&
    (paid.currency === undefined || paid.currency === payment.currency)
  )
    return true;
  await deps.report('money', `Payment ${payment.id}`, {
    message: `${PAYMENT_LABELS[payment.method]} took a different amount or currency than was asked for`,
  });
  return false;
}

/**
 * Asks the provider about a payment and records the answer. This is the only way a payment is confirmed:
 * callbacks, polling, retries and the sweeper all come through here.
 */
export async function checkPayment(deps: Deps, payment: PaymentDoc): Promise<PaymentDoc> {
  if (payment.status === 'confirmed' || payment.status === 'failed') return payment;
  await Payment.updateOne({ id: payment.id }, { $set: { lastCheckedAt: new Date() } });
  const result = await providerFor(deps, payment).check(payment.checkoutRequestId);
  if (result.state === 'confirmed') {
    if (await agrees(deps, payment, result)) await confirm(deps, payment, result.receipt);
  } else if (result.state === 'failed') await fail(payment, 'failed', result.code);
  return Payment.findById(payment.id).orFail();
}

/** Money is in KIOSK's account with the provider. It belongs to the customer until the order is delivered. */
async function bookReceipt(payment: PaymentDoc, session: Tx): Promise<void> {
  const order = payment.orderId ? await Order.findById(payment.orderId).session(session) : null;
  const { collectionPercent, providerPercent } = await configAt('costs');
  const { provider } = payment;
  const base = {
    reference: payment.mpesaReceipt ?? payment.checkoutRequestId,
    orderId: order?.id,
    accountId: order?.customerId,
    simulated: order?.review ?? false,
  };
  await post(
    [
      {
        ...base,
        key: `payment:${payment.id}`,
        type: 'customer_payment',
        debit: provider,
        credit: order ? 'customer_deposits' : 'unmatched_receipts',
        amount: payment.amount,
      },
      {
        ...base,
        key: `payment-cost:${payment.id}`,
        type: 'processing_fee',
        debit: 'payment_cost',
        credit: provider,
        amount: percentOf(payment.amount, providerPercent[provider] ?? collectionPercent),
      },
    ],
    'system:payments',
    session,
  );
}

/** Cash a rider sent from their own M-Pesa. Anything over what they held is owed back to them. */
async function bookCashIn(payment: PaymentDoc, session: Tx): Promise<void> {
  const riderId = payment.riderId!;
  await lockPayee(riderId, session);
  const { cashInHand } = await Rider.findById(riderId).session(session).orFail();
  const cash = Math.min(cashInHand, payment.amount);
  if (cash) await moveRiderCash(riderId, -cash, session);
  const base = {
    type: 'cash_handed_in' as const,
    debit: payment.provider,
    riderId,
    reference: payment.checkoutRequestId,
  };
  await post(
    [
      { ...base, key: `cash-in:${payment.id}`, credit: 'rider_cash', amount: cash },
      {
        ...base,
        key: `cash-in-extra:${payment.id}`,
        credit: 'rider_payable',
        amount: payment.amount - cash,
      },
    ],
    'system:payments',
    session,
  );
}

export async function startCashIn(deps: Deps, account: AccountDoc, riderId: string, amount: number) {
  await consume(`stk:${account.id}`, 10, 600);
  // Two taps together must not send two prompts.
  await consume(`cash-in:${riderId}`, 1, 5, 'There’s already a prompt on your phone.');
  const rider = await Rider.findById(riderId).orFail();
  if (amount > rider.cashInHand)
    throw new ApiError(409, 'TOO_MUCH', `You’re holding ${formatMoney(rider.cashInHand)}.`);
  if (await Payment.exists({ riderId, status: 'pending', createdAt: { $gt: new Date(Date.now() - MINUTE) } }))
    throw new ApiError(409, 'PROMPT_SENT', 'There’s already a prompt on your phone.');
  // Riders hand cash in the way most people there pay by phone.
  const { payments, currency } = here();
  const method = PROMPT_METHODS.find((m) => payments[m]) ?? 'mpesa';
  const provider = payments[method] ?? 'mpesa';
  const simulated = isSimulated(deps, account.phone, provider);
  return ask(
    providerFor(deps, { simulated, provider }),
    { method, phone: account.phone, email: '', amount, currency: currency.code, reference: 'CASH' },
    { riderId, phone: account.phone, amount, simulated, provider, method },
  ).catch(async (err: unknown) => {
    await deps.report('mpesa', err, { message: 'M-Pesa prompt failed' });
    throw new ApiError(
      502,
      'MPESA_UNAVAILABLE',
      `We couldn’t reach ${PAYMENT_LABELS[method]}. Try again in a moment.`,
    );
  });
}

async function confirm(deps: Deps, { id }: PaymentDoc, receipt?: string): Promise<void> {
  let arrived: string | undefined;
  await transaction(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { id, status: { $ne: 'confirmed' } },
      { $set: { status: 'confirmed', verifiedAt: new Date(), resultCode: '0' } },
      { session },
    );
    // Already confirmed by a callback, a poll or the sweeper. Money without an order waits for staff.
    if (!payment) return;
    if (payment.riderId) return bookCashIn(payment, session);
    await bookReceipt(payment, session);
    if (!payment.orderId) return;
    const paid = await Order.updateOne(
      {
        id: payment.orderId,
        status: { $nin: CLOSED_ORDER_STATUSES },
        paymentStatus: { $nin: ['paid', 'refunded'] },
      },
      { $set: { paymentStatus: 'paid', paymentMethod: payment.method } },
      { session },
    );
    if (paid.matchedCount === 1) {
      arrived = payment.orderId;
      return;
    }
    await Refund.create(
      [
        {
          orderId: payment.orderId,
          amount: payment.amount,
          reason: 'Payment arrived after the order was paid or closed',
          kind: 'overpayment',
        },
      ],
      { session },
    );
    deps.logger.warn({ orderId: String(payment.orderId) }, 'Late or duplicate payment: refund opened');
  });
  if (receipt) await saveReceipt(deps, id, receipt);
  await attachReceipt(deps, id);
  if (!arrived) return;
  const order = await Order.findById(arrived).orFail();
  orderArrived(deps, order);
  paymentArrived(deps, order);
}

async function fail({ id }: PaymentDoc, status: 'failed' | 'expired', resultCode?: string): Promise<void> {
  await transaction(async (session) => {
    const payment = await Payment.findOne({
      id,
      status: status === 'expired' ? 'pending' : { $in: ['pending', 'expired'] },
    })
      .session(session)
      .forUpdate();
    if (!payment) return;
    await Payment.updateOne({ id }, { $set: { status, ...(resultCode && { resultCode }) } }, { session });
    // An expired payment had already let go of its order.
    if (payment.status !== 'pending' || !payment.orderId) return;
    await Order.updateOne(
      { id: payment.orderId, paymentStatus: 'processing' },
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

/** The payer's number is kept once, with the payment. The message it came in is kept for its receipt and result. */
const withoutPhone = (message: { Body: { stkCallback: Callback } }) => {
  const { stkCallback } = message.Body;
  const { CallbackMetadata: data } = stkCallback;
  return {
    Body: {
      stkCallback: {
        ...stkCallback,
        ...(data && { CallbackMetadata: { Item: data.Item.filter((i) => i.Name !== 'PhoneNumber') } }),
      },
    },
  };
};

/** STK Query doesn't return the receipt, so it comes from the callback, once the payment is confirmed. */
async function attachReceipt(deps: Deps, paymentId: string): Promise<void> {
  const payment = await Payment.findOne({
    id: paymentId,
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
  await saveReceipt(deps, paymentId, receipt);
}

/** Receipts are unique, so one payment can never pay for two orders. */
async function saveReceipt(deps: Deps, paymentId: string, receipt: string): Promise<void> {
  try {
    await Payment.updateOne(
      { id: paymentId, mpesaReceipt: { $exists: false } },
      { $set: { mpesaReceipt: receipt } },
    );
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    await deps.report('money', `Payment ${paymentId}`, {
      message: 'Receipt already used by another payment',
    });
  }
}

/** A callback is only a hint to go and ask Safaricom. What it claims is never believed by itself. */
export const handleCallback = (deps: Deps, raw: unknown): Promise<void> =>
  // Daraja is Kenya's, so whoever calls, this is about money in Kenya.
  inCountry('KE', () => darajaCallback(deps, raw));

async function darajaCallback(deps: Deps, raw: unknown): Promise<void> {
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
      { upsert: true },
    ).orFail();
  }
  // Keep the first one only; repeats change nothing.
  await Payment.updateOne(
    { id: payment.id, rawCallback: { $exists: false } },
    { $set: { rawCallback: withoutPhone(parsed.data) } },
  );
  // Safaricom once said this failed and now says it was paid. Ask again instead of losing the money.
  if (payment.status === 'failed' && String(stkCallback.ResultCode) === '0') {
    if ((await providerFor(deps, payment).check(checkoutRequestId)).state === 'confirmed') {
      await deps.report('money', `Payment ${payment.id}`, {
        message: 'M-Pesa confirmed a payment it had reported as failed',
      });
      await confirm(deps, payment);
    }
  } else await checkPayment(deps, payment);
  await attachReceipt(deps, payment.id);
}

/** Any other provider's message. It only names a payment; what happened is asked of the provider itself. */
export async function handleHook(deps: Deps, provider: PaymentProvider, reference: string): Promise<void> {
  const payment = await acrossCountries(() =>
    Payment.findOne({ checkoutRequestId: reference, provider }).exec(),
  );
  if (!payment || payment.simulated)
    return void deps.logger.warn('Ignored a message about an unknown payment');
  await inCountry(payment.country, () => checkPayment(deps, payment));
}

const latest = (orderId: string) => Payment.findOne({ orderId }).sort({ createdAt: -1, id: -1 });

/** Settles whatever prompt is outstanding, so a new choice can't lead to paying twice. */
async function clearPending(deps: Deps, orderId: string, allowWaiting: boolean): Promise<void> {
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

/** Asks for an order's money, whichever way the customer chose. The amount is the order's own. */
export async function startPayment(
  deps: Deps,
  account: AccountDoc,
  orderId: string,
  phone: string,
  wanted?: PaymentMethod,
): Promise<void> {
  const chosen = await Order.findOne({ id: orderId, customerId: account.id });
  const method = wanted ?? chosen?.paymentMethod ?? 'mpesa';
  const provider = here().payments[method];
  if (!provider) throw new ApiError(409, 'CANT_PAY', 'This order is paid with cash.');
  await checkMethod(deps, method);
  // Nobody is asked to pay for something the shop can't take any more.
  if (chosen) await checkStillOpen(chosen);
  await consume(`stk:${account.id}`, 10, 600);
  await consume(`stk-phone:${phone}`, 10, 600);
  await clearPending(deps, orderId, false);

  // Taking the order first means two taps can't send two prompts.
  const order = await transaction(async (session) =>
    Order.findOneAndUpdate(
      {
        id: orderId,
        customerId: account.id,
        status: { $nin: CLOSED_ORDER_STATUSES },
        paymentStatus: { $in: ['unpaid', 'failed'] },
        paymentMethod: { $ne: 'cash' },
      },
      { $set: { paymentStatus: 'processing', paymentStartedAt: new Date(), paymentMethod: method } },
      { session },
    ),
  );
  if (!order)
    throw new ApiError(409, 'CANT_PAY', `This order can’t be paid by ${PAYMENT_LABELS[method]} right now.`);

  const simulated = isSimulated(deps, account.phone, provider);
  const { currency } = here();
  try {
    await ask(
      providerFor(deps, { simulated, provider }),
      {
        method,
        phone,
        // Paystack insists on an address. Nobody reads this one, and it says nothing about the customer.
        email: account.email ?? `${order.number.toLowerCase()}@orders.kiosk.invalid`,
        amount: order.total,
        currency: currency.code,
        reference: order.number,
      },
      { orderId, phone, amount: order.total, simulated, provider, method },
    );
  } catch (err) {
    await deps.report('mpesa', err, { message: 'M-Pesa prompt failed' });
    // If the provider never answered, the prompt may still be on its way. Where the payment has a name already,
    // it is checked like any other. With Daraja the sweeper frees the order after a couple of minutes, and money
    // that does arrive is recorded as unmatched.
    if (err instanceof PushRefused)
      await Order.updateOne(
        { id: orderId, paymentStatus: 'processing' },
        { $set: { paymentStatus: 'failed' } },
      );
    throw new ApiError(
      502,
      'MPESA_UNAVAILABLE',
      `We couldn’t reach ${PAYMENT_LABELS[method]}. Try again in a moment.`,
    );
  }
}

export async function payWithCash(deps: Deps, account: AccountDoc, orderId: string): Promise<void> {
  const order = await Order.findOne({ id: orderId, customerId: account.id });
  if (order?.recipient) checkCashForOthers(await configAt('recipients'), order.recipient.gift);
  if (order) await checkStillOpen(order);
  if (order) await checkCash(await configAt('checkout'), account, order.total);
  await clearPending(deps, orderId, true);
  const changed = await Order.updateOne(
    {
      id: orderId,
      customerId: account.id,
      status: { $nin: CLOSED_ORDER_STATUSES },
      paymentStatus: { $in: ['unpaid', 'failed'] },
    },
    {
      $set: {
        paymentMethod: 'cash',
        paymentStatus: 'unpaid',
        // Whoever is asked for money is told who sent the order.
        ...(order?.recipient && { 'recipient.showSender': true }),
      },
    },
  );
  if (!changed.matchedCount)
    throw new ApiError(409, 'CANT_SWITCH', 'This order can’t be changed to cash right now.');
  if (changed.matchedCount) orderArrived(deps, await Order.findById(orderId).orFail());
}

/** What the payment screen polls. It asks Safaricom too, in case the callback never comes. */
export async function paymentStatus(deps: Deps, order: OrderDoc) {
  let payment = await latest(order.id);
  if (payment?.status === 'pending') {
    const due = new Date(Date.now() - CHECK_EVERY);
    const mine = await Payment.updateOne(
      {
        id: payment.id,
        status: 'pending',
        $or: [{ lastCheckedAt: { $exists: false } }, { lastCheckedAt: { $lte: due } }],
      },
      { $set: { lastCheckedAt: new Date() } },
    );
    if (mine.matchedCount)
      payment = await checkPayment(deps, payment).catch((err: unknown) => {
        deps.logger.warn({ err }, 'Payment status check failed');
        return payment;
      });
  }
  const fresh = await Order.findById(order.id).orFail();
  const confirmed = await Payment.findOne({ orderId: order.id, status: 'confirmed' });
  return {
    orderId: String(order.id),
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
    checkoutUrl: payment?.status === 'pending' ? (payment.checkoutUrl ?? null) : null,
    simulated: payment?.simulated ?? false,
    cashAllowed: !fresh.recipient || cashForOthers(await configAt('recipients'), fresh.recipient.gift),
  };
}

export async function simulateOutcome(deps: Deps, which: object, outcome: 'paid' | 'wrong_pin') {
  const payment = await Payment.findOneAndUpdate(
    { ...which, status: 'pending', simulated: true, simulatedOutcome: { $exists: false } },
    { $set: { simulatedOutcome: outcome } },
    {},
  );
  if (!payment) throw new ApiError(409, 'NO_TEST_PAYMENT', 'There’s no test payment waiting.');
  if (outcome === 'paid')
    await Payment.updateOne(
      { id: payment.id },
      { $set: { mpesaReceipt: `SIM${String(payment.id).slice(-9).toUpperCase()}` } },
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
    if (!(await Payment.exists({ orderId: order.id, status: 'pending' })))
      await Order.updateOne(
        { id: order.id, paymentStatus: 'processing', paymentStartedAt: order.paymentStartedAt! },
        { $set: { paymentStatus: 'failed' } },
      );

  const abandoned = await Order.find({
    status: 'pending',
    paymentMethod: { $ne: 'cash' },
    paymentStatus: { $in: ['unpaid', 'failed'] },
    createdAt: before(CANCEL_UNPAID_AFTER),
  }).limit(200);
  for (const order of abandoned)
    await transaction((session) =>
      closeOrder(
        { id: order.id, paymentMethod: { $ne: 'cash' }, paymentStatus: { $in: ['unpaid', 'failed'] } },
        ['pending'],
        'cancelled',
        order.customerId,
        NOT_THE_SHOP.unpaid,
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
    inEachCountry(() => Promise.all([sweepPayments(deps), tellMissed(deps), closeUnanswered(deps)]))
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
  session: Tx,
): Promise<{ order: OrderDoc; payment: PaymentDoc }> {
  const found = await Order.findOne({ number }).session(session);
  if (!found) throw new ApiError(404, 'NOT_FOUND', 'There’s no order with that number.');
  const payment = await Payment.findOneAndUpdate(
    { id: paymentId, ...UNMATCHED, amount: found.total },
    { $set: { orderId: found.id } },
    { session },
  );
  if (!payment)
    throw new ApiError(
      409,
      'NO_MATCH',
      `The payment must be unmatched and exactly ${formatMoney(found.total)}. Otherwise send it back.`,
    );
  const order = await Order.findOneAndUpdate(
    {
      id: found.id,
      status: { $nin: CLOSED_ORDER_STATUSES },
      paymentStatus: { $in: ['unpaid', 'failed', 'processing'] },
    },
    { $set: { paymentStatus: 'paid', paymentMethod: payment.method } },
    { session },
  );
  if (!order)
    throw new ApiError(409, 'ORDER_CLOSED', 'That order is already paid or closed. Send the money back.');
  await post(
    [
      {
        key: `match:${payment.id}`,
        type: 'customer_payment',
        debit: 'unmatched_receipts',
        credit: 'customer_deposits',
        amount: payment.amount,
        orderId: order.id,
        accountId: order.customerId,
        reference: payment.mpesaReceipt ?? payment.checkoutRequestId,
      },
    ],
    actor,
    session,
  );
  return { order, payment };
}
