import { formatMoney } from '@kiosk/utilities';
import { isDuplicate, newId, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Payout, type PayoutDoc } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider, Staff } from '../models/marketplace';
import { Payment, Refund } from '../models/payments';
import { configAt } from './config';
import { countryNow, inCountry } from '../country';
import { countryOfPhone } from '@kiosk/shared-types';
import { balance, lockPayee, post, type Posting } from './ledger';
import { PayRefused } from './mpesa';
import { notify } from './notify';
import { moveRiderCash } from './settle';

const providerNames = {
  mpesa: 'the M-Pesa portal',
  airtel: 'Airtel’s website',
  mtn: 'MTN’s website',
  paystack: 'Paystack’s website',
};
type Payee = 'business' | 'rider';
/** Money that arrived without an order. Only staff can say what it was for. */
export const UNMATCHED = {
  status: 'confirmed' as const,
  orderId: { $exists: false },
  riderId: { $exists: false },
  returned: { $ne: true },
};

/** Where KIOSK's money for payouts sits. Only Daraja, in Kenya, can be told to send it. */
const payer = () => (countryNow() === 'KE' ? ('mpesa' as const) : ('bank' as const));

const REAL = { simulated: { $ne: true } };

const owner = (p: PayoutDoc) => ({
  ...(p.payeeType === 'business' && { businessId: p.payeeId }),
  ...(p.payeeType === 'rider' && { riderId: p.payeeId }),
  ...(p.payeeType === 'customer' && p.refundId ? { accountId: p.payeeId } : {}),
});
const owedFrom = {
  business: 'business_payable',
  rider: 'rider_payable',
  customer: 'refunds_payable',
} as const;

/** Sets the money aside, so it can't be paid out twice while a payout is on its way. */
async function reserve(payout: PayoutDoc, actor: string, session: Tx) {
  await post(
    [
      {
        key: `payout:${payout.id}`,
        type: 'payout',
        debit: owedFrom[payout.payeeType],
        credit: 'payouts_in_transit',
        amount: payout.net,
        reference: String(payout.id),
        simulated: payout.payeeType === 'customer' && payout.simulated,
        ...owner(payout),
      },
    ],
    actor,
    session,
  );
}

/** One payee's payout, or null if there is nothing to send. */
async function prepareOne(
  payeeType: Payee,
  payeeId: string,
  destination: { channel: 'b2c' | 'till' | 'paybill'; to: string },
  minimum: number,
  actor: string,
): Promise<PayoutDoc | null> {
  try {
    return await transaction(async (session) => {
      await lockPayee(payeeId, session);
      if (
        await Payout.exists(
          {
            payeeId,
            payeeType,
            status: { $in: ['waiting', 'sending', 'unknown', 'failed'] },
          },
          { session },
        )
      )
        return null;
      const field = payeeType === 'business' ? 'businessId' : 'riderId';
      const gross = await balance(owedFrom[payeeType], { [field]: payeeId, ...REAL }, session);
      const cash =
        payeeType === 'rider' ? (await Rider.findById(payeeId).session(session).orFail()).cashInHand : 0;
      const deductions = Math.min(Math.max(gross, 0), cash);
      const net = gross - deductions;
      if (net < minimum) return null;
      if (deductions) {
        await moveRiderCash(payeeId, -deductions, session);
        await post(
          [
            {
              key: `cash-kept:${newId()}`,
              type: 'cash_handed_in',
              debit: 'rider_payable',
              credit: 'rider_cash',
              amount: deductions,
              riderId: payeeId,
              reference: 'Taken from pay',
            },
          ],
          actor,
          session,
        );
      }
      const last = await Payout.findOne({ payeeId, payeeType, status: 'paid' })
        .sort({ periodTo: -1 })
        .session(session);
      const [payout] = await Payout.create(
        [
          {
            payeeType,
            payeeId,
            ...(last && { periodFrom: last.periodTo }),
            periodTo: new Date(),
            gross,
            deductions,
            net,
            channel: destination.channel,
            destination: destination.to,
            provider: payer(),
            preparedBy: actor,
          },
        ],
        { session },
      );
      await reserve(payout!, actor, session);
      return payout!;
    });
  } catch (err) {
    // Another batch got there first.
    if (isDuplicate(err)) return null;
    throw err;
  }
}

/** Works out what every business or rider is owed. Nothing is sent until someone approves it. */
export async function prepareBatch(payeeType: Payee, actor: string): Promise<PayoutDoc[]> {
  const { minimumPayout } = await configAt('settlements');
  const made: (PayoutDoc | null)[] = [];
  if (payeeType === 'business')
    for (const b of await Business.find({
      status: { $ne: 'pending' },
      review: false,
      payoutHold: false,
    }))
      made.push(
        await prepareOne('business', b.id, { channel: b.tillKind, to: b.till }, minimumPayout, actor),
      );
  else
    for (const r of await Rider.find({ payoutHold: false })) {
      const account = await Account.findById(r.accountId);
      if (account && !account.deletion)
        made.push(
          await prepareOne(
            'rider',
            r.id,
            { channel: 'b2c', to: r.payPhone ?? account.phone },
            minimumPayout,
            actor,
          ),
        );
    }
  return made.filter((p) => p !== null);
}

/** A rider asking for their pay now. It still waits for a person to approve it. */
export async function requestPayout(riderId: string, phone: string): Promise<PayoutDoc> {
  const { minimumPayout } = await configAt('settlements');
  if (await Rider.exists({ id: riderId, payoutHold: true }))
    throw new ApiError(409, 'ON_HOLD', 'Your payouts are on hold. Call KIOSK support.');
  const payout = await prepareOne(
    'rider',
    riderId,
    { channel: 'b2c', to: phone },
    minimumPayout,
    'system:rider-request',
  );
  if (!payout)
    throw new ApiError(
      409,
      'NOTHING_TO_PAY',
      `A payout is already on its way, or there’s less than ${formatMoney(minimumPayout)} to send.`,
    );
  return payout;
}

/** Refunds go back to the phone that paid. The approval of the refund is the approval to send it. */
export async function refundPayout(
  deps: Deps,
  refundId: string,
  actor: string,
  session: Tx,
): Promise<PayoutDoc> {
  const refund = await Refund.findById(refundId).session(session).orFail();
  const order = await Order.findById(refund.orderId).session(session).orFail();
  const [paid, account] = await Promise.all([
    Payment.findOne({ orderId: order.id, status: 'confirmed' }).sort({ createdAt: -1 }),
    Account.findById(order.customerId),
  ]);
  // Safaricom hides the number in some callbacks; money can't be sent to a hidden one.
  const phone = countryOfPhone(paid?.phone ?? '')
    ? paid!.phone!
    : account?.deletion
      ? undefined
      : account?.phone;
  if (!phone) throw new ApiError(409, 'NO_PHONE', 'There’s no phone number to send this refund to.');
  const [payout] = await Payout.create(
    [
      {
        payeeType: 'customer',
        payeeId: order.customerId,
        refundId,
        periodTo: new Date(),
        gross: refund.amount,
        net: refund.amount,
        channel: 'b2c',
        // A card or another wallet gets its money back the way it came.
        provider: paid?.provider ?? payer(),
        destination: phone,
        preparedBy: actor,
        // Test money goes back as test money.
        simulated:
          order.review || (paid ? paid.simulated : !deps.mpesa && deps.env.KIOSK_ENV !== 'production'),
      },
    ],
    { session },
  );
  await reserve(payout!, actor, session);
  return payout!;
}

/** Sends money that matched no order back to the phone it came from. */
export async function returnPayment(
  deps: Deps,
  paymentId: string,
  actor: string,
  session: Tx,
): Promise<PayoutDoc> {
  const payment = await Payment.findOneAndUpdate(
    { id: paymentId, ...UNMATCHED },
    { $set: { returned: true } },
    { session },
  );
  if (!payment) throw new ApiError(409, 'NOT_UNMATCHED', 'This payment has already been dealt with.');
  if (!countryOfPhone(payment.phone ?? ''))
    throw new ApiError(409, 'NO_PHONE', 'The number was hidden. Return it from the provider’s own website.');
  await post(
    [
      {
        key: `return:${payment.id}`,
        type: 'refund',
        debit: 'unmatched_receipts',
        credit: 'refunds_payable',
        amount: payment.amount,
        reference: payment.mpesaReceipt ?? payment.checkoutRequestId,
      },
    ],
    actor,
    session,
  );
  const [payout] = await Payout.create(
    [
      {
        payeeType: 'customer',
        payeeId: payment.id,
        paymentId: payment.id,
        periodTo: new Date(),
        gross: payment.amount,
        net: payment.amount,
        channel: 'b2c',
        provider: payment.provider,
        destination: payment.phone!,
        preparedBy: actor,
        simulated: payment.simulated,
      },
    ],
    { session },
  );
  await reserve(payout!, actor, session);
  return payout!;
}

export async function approve(
  deps: Deps,
  id: string | string,
  actor: string,
  record: (payout: PayoutDoc, session: Tx) => Promise<void>,
): Promise<PayoutDoc> {
  const { twoPeople } = await configAt('settlements');
  const requestId = crypto.randomUUID();
  // Claiming it first means two clicks, or two people, can't send it twice.
  const payout = await transaction(async (session) => {
    const current = await Payout.findById(id).session(session);
    if (!current) throw notFound('Payout not found.');
    if (twoPeople && current.preparedBy === actor)
      throw new ApiError(403, 'SAME_PERSON', 'Someone else has to approve a payout you prepared.');
    const claimed = await Payout.findOneAndUpdate(
      { id: id, status: { $in: ['waiting', 'failed'] } },
      {
        $set: { status: 'sending', approvedBy: actor, requestId, sentAt: new Date() },
        $unset: { failure: 1, conversationId: 1 },
        $inc: { attempts: 1 },
      },
      { session },
    );
    if (!claimed) throw new ApiError(409, 'ALREADY_SENT', 'This payout has already been sent or cancelled.');
    await record(claimed, session);
    return claimed;
  });

  const pretend =
    payout.payeeType === 'customer' ? payout.simulated : !deps.mpesa && deps.env.KIOSK_ENV !== 'production';
  if (!pretend && (payout.provider !== 'mpesa' || !deps.mpesa)) {
    // Nothing here can send it, so a person does, and records the reference like any payout without an answer.
    const from = payout.provider === 'bank' ? 'the bank' : providerNames[payout.provider];
    await Payout.updateOne(
      { id: payout.id, status: 'sending' },
      { $set: { status: 'unknown', failure: `Send this from ${from}, then record the reference here.` } },
    );
  } else if (pretend) {
    // Never in production, except for store reviewers: the API won't start there without Daraja.
    await Payout.updateOne({ id: payout.id }, { $set: { simulated: true } });
    await settle(deps, payout.id, { ok: true, receipt: `SIM${String(payout.id).slice(-9).toUpperCase()}` });
  } else {
    try {
      const { conversationId } = await deps.mpesa!.pay({
        requestId,
        channel: payout.channel,
        to: payout.destination,
        amount: payout.net,
        reference: payout.payeeType === 'customer' ? 'Refund' : 'KIOSK pay',
      });
      await Payout.updateOne({ id: payout.id }, { $set: { conversationId } });
    } catch (err) {
      await deps.report('mpesa', err, { message: 'Payout request failed' });
      if (err instanceof PayRefused) await settle(deps, payout.id, { ok: false, reason: err.message });
      // No answer: it may have gone through, so it must not simply be tried again.
      else
        await Payout.updateOne(
          { id: payout.id, status: 'sending' },
          { $set: { status: 'unknown', failure: 'Safaricom didn’t answer. Check before sending again.' } },
        );
    }
  }
  return Payout.findById(payout.id).orFail();
}

type Outcome = { ok: true; receipt: string } | { ok: false; reason: string };

/** Records what happened to a payout, once. */
export async function settle(deps: Deps, id: string, outcome: Outcome, actor = 'system:payouts') {
  const { payoutFee } = await configAt('costs');
  const sent = await transaction(async (session) => {
    const payout = await Payout.findOneAndUpdate(
      { id: id, status: { $in: ['sending', 'unknown'] } },
      {
        $set: outcome.ok
          ? { status: 'paid', mpesaRef: outcome.receipt, paidAt: new Date() }
          : { status: 'failed', failure: outcome.reason.slice(0, 200) },
        ...(outcome.ok && { $unset: { failure: 1 } }),
      },
      { session },
    );
    if (!payout || !outcome.ok) return;
    const base = {
      reference: outcome.receipt,
      simulated: payout.payeeType === 'customer' && payout.simulated,
      ...owner(payout),
    };
    const rows: Posting[] = [
      {
        ...base,
        key: `payout-sent:${id}`,
        type: 'payout',
        debit: 'payouts_in_transit',
        credit: payout.provider,
        amount: payout.net,
      },
      {
        ...base,
        key: `payout-fee:${id}`,
        type: 'processing_fee',
        debit: 'payment_cost',
        credit: payout.provider,
        amount: payoutFee,
      },
    ];
    await post(rows, actor, session);
    if (payout.refundId)
      await Refund.updateOne({ id: payout.refundId }, { $set: { status: 'paid' } }, { session });
    return payout;
  });
  if (sent) deps.background(tellPayee(deps, sent), 'Payout notice');
}

async function tellPayee(deps: Deps, payout: PayoutDoc): Promise<void> {
  const { payeeType, payeeId, net } = payout;
  const accountId =
    payeeType === 'customer'
      ? payeeId
      : payeeType === 'rider'
        ? (await Rider.findById(payeeId))?.accountId
        : (await Staff.findOne({ businessId: payeeId, staffRole: 'owner', active: true }))?.accountId;
  if (!accountId) return;
  const [title, body, path] = {
    customer: ['Refund sent', `${formatMoney(net)} is on its way back to you.`, '/customer/orders'],
    rider: ['You’ve been paid', `${formatMoney(net)} of your earnings has been sent.`, '/rider/earnings'],
    business: ['Payout sent', `${formatMoney(net)} from your sales has been sent.`, '/business/sales'],
  }[payeeType] as [string, string, string];
  // M-Pesa sends its own SMS.
  await notify(deps, [accountId], { title, body, path }, { to: payeeType, sms: false });
}

/** Calls off a payout that hasn't gone, and gives the money back to what the payee is owed. */
export async function cancelPayout(id: string | string, actor: string, session: Tx) {
  const payout = await Payout.findOneAndUpdate(
    { id: id, status: { $in: ['waiting', 'failed'] }, payeeType: { $ne: 'customer' } },
    { $set: { status: 'cancelled' } },
    { session },
  );
  if (!payout)
    throw new ApiError(409, 'CANT_CANCEL', 'Only a payout that hasn’t been sent can be cancelled.');
  await post(
    [
      {
        key: `payout-cancelled:${payout.id}`,
        type: 'payout',
        debit: 'payouts_in_transit',
        credit: owedFrom[payout.payeeType],
        amount: payout.net,
        reference: String(payout.id),
        ...owner(payout),
      },
    ],
    actor,
    session,
  );
  return payout;
}

/** Safaricom's result for a B2C or B2B payment, matched to the exact request we sent. */
export const handleResult = (deps: Deps, raw: unknown): Promise<void> =>
  inCountry('KE', () => darajaResult(deps, raw));

async function darajaResult(deps: Deps, raw: unknown): Promise<void> {
  const result = (raw as { Result?: Record<string, unknown> } | null)?.Result;
  const conversationId = result?.ConversationID;
  if (!result || typeof conversationId !== 'string')
    return void deps.logger.warn('Ignored a malformed payout result');
  const payout = await Payout.findOne({
    $or: [{ conversationId }, { requestId: String(result.OriginatorConversationID) }],
  });
  if (!payout) return void deps.logger.warn('Ignored a result for an unknown payout');
  if (payout.simulated) return;
  if (String(result.ResultCode) === '0' && ['failed', 'cancelled', 'waiting'].includes(payout.status)) {
    // It may already be on its way a second time, so nothing is changed here.
    await deps.report('money', `Payout ${payout.id}`, {
      message: 'Safaricom says it paid a payout that isn’t being sent. Check the statement',
    });
    return;
  }
  if (String(result.ResultCode) !== '0')
    return settle(deps, payout.id, {
      ok: false,
      reason: String(result.ResultDesc ?? 'Safaricom declined it'),
    });

  const parameters = (result.ResultParameters as { ResultParameter?: unknown } | undefined)?.ResultParameter;
  const amount = (Array.isArray(parameters) ? parameters : []).find((p: { Key?: string }) =>
    ['TransactionAmount', 'Amount'].includes(p.Key ?? ''),
  ) as { Value?: unknown } | undefined;
  const receipt = result.TransactionID;
  if (typeof receipt !== 'string' || !receipt || (amount && Number(amount.Value) !== payout.net)) {
    if (payout.status === 'sending')
      await deps.report('money', `Payout ${payout.id}`, {
        message: 'Payout result has a different amount or no receipt',
      });
    await Payout.updateOne(
      { id: payout.id, status: 'sending' },
      {
        $set: {
          status: 'unknown',
          failure: 'Safaricom reported a different amount or no receipt. Check the statement.',
        },
      },
    );
    return;
  }
  await settle(deps, payout.id, { ok: true, receipt });
}

/** Payouts Safaricom never reported back on need a person to look at the M-Pesa statement. */
export const markStuck = () =>
  Payout.updateMany(
    { status: 'sending', sentAt: { $lt: new Date(Date.now() - 15 * 60_000) } },
    { $set: { status: 'unknown', failure: 'No result from Safaricom after 15 minutes.' } },
  );
