import { isDuplicate, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { CreditMove, PointLot, PointMove, Referral } from '../models/finance';
import { Account, type AccountDoc } from '../models/identity';
import { Order, type OrderDoc } from '../models/marketplace';
import { Payment } from '../models/payments';
import { configAt } from './config';
import { post } from './ledger';

type CreditKind = 'referral' | 'loyalty' | 'order' | 'returned' | 'goodwill';

/** Changes someone's KIOSK credit. The key makes it happen once; the filter keeps it at 0 or above. */
export async function moveCredit(
  accountId: string,
  change: number,
  kind: CreditKind,
  key: string,
  session: Tx,
  orderId?: string,
): Promise<void> {
  if (!change) return;
  const moved = await Account.updateOne(
    { id: accountId, ...(change < 0 && { credit: { $gte: -change } }) },
    { $inc: { credit: change } },
    { session },
  );
  if (!moved.matchedCount)
    throw new ApiError(409, 'CREDIT_CHANGED', 'Your KIOSK credit has changed. Check your basket.');
  await CreditMove.create([{ key, accountId, change, kind, ...(orderId && { orderId }) }], { session });
}

/** Unambiguous characters only: no 0/O or 1/I. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export async function referralCode(account: AccountDoc): Promise<string> {
  if (account.referralCode) return account.referralCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(7));
    const code = Array.from(bytes, (b) => ALPHABET[b % 32]).join('');
    try {
      await Account.updateOne(
        { id: account.id, referralCode: { $exists: false } },
        { $set: { referralCode: code } },
      );
      return (await Account.findById(account.id).orFail()).referralCode!;
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
  }
  throw new Error('Could not make a referral code');
}

export async function useReferral(deps: Deps, friend: AccountDoc, code: string): Promise<void> {
  if (!(await configAt('referral')).on)
    throw new ApiError(409, 'REFERRALS_OFF', 'Invitations aren’t open at the moment.');
  const referrer = await Account.findOne({ referralCode: code, deletion: { $exists: false } });
  if (!referrer) throw new ApiError(400, 'BAD_REFERRAL', 'We don’t know that code. Check it and try again.');
  if (referrer.id === friend.id) throw new ApiError(400, 'OWN_REFERRAL', 'You can’t use your own code.');
  if (await Order.exists({ customerId: friend.id }))
    throw new ApiError(409, 'NOT_NEW', 'Invitation codes are for people who haven’t ordered yet.');
  try {
    await Referral.create({
      referrerId: referrer.id,
      friendId: friend.id,
      phoneHash: deps.vault.hash('referral-phone', friend.phone),
    });
  } catch (err) {
    if (isDuplicate(err))
      throw new ApiError(409, 'ALREADY_REFERRED', 'This phone number has already used an invitation.');
    throw err;
  }
}

/** Pays both people. Also used when staff release a referral that was held. */
export async function payReferral(referralId: string, actor: string, session: Tx): Promise<void> {
  const config = await configAt('referral');
  const referral = await Referral.findOneAndUpdate(
    { id: referralId, status: { $in: ['waiting', 'held'] }, orderId: { $exists: true } },
    { $set: { status: 'rewarded', rewardedAt: new Date() }, $unset: { reason: 1 } },
    { session },
  );
  if (!referral) throw new ApiError(409, 'ALREADY_DECIDED', 'This referral has already been decided.');
  for (const [who, accountId, amount] of [
    ['referrer', referral.referrerId, config.referrerReward],
    ['friend', referral.friendId, config.friendReward],
  ] as const) {
    const key = `referral:${referral.id}:${who}`;
    // Someone who has since deleted their account gets nothing, and nothing is owed.
    if (await Account.exists({ id: accountId, deletion: { $exists: true } }, { session })) continue;
    await moveCredit(accountId, amount, 'referral', key, session);
    await post(
      [
        {
          key,
          type: 'referral_reward',
          debit: 'referral_cost',
          credit: 'customer_credit',
          amount,
          accountId,
          orderId: referral.orderId ?? undefined,
          reference: `Referral ${who}`,
        },
      ],
      actor,
      session,
    );
  }
}

async function referralFor(order: OrderDoc, session: Tx): Promise<void> {
  const referral = await Referral.findOne({ friendId: order.customerId, status: 'waiting' }).session(session);
  if (!referral) return;
  const config = await configAt('referral');
  if (!config.on || order.subtotal < config.minimumOrder) return;
  const referrer = await Account.findById(referral.referrerId).session(session);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [sameWallet, recent] = await Promise.all([
    referrer && Payment.exists({ orderId: order.id, phone: referrer.phone }),
    Referral.count({
      referrerId: referral.referrerId,
      status: 'rewarded',
      rewardedAt: { $gte: since },
    }),
  ]);
  const reason =
    !referrer || referrer.deletion
      ? 'The person who invited them has left KIOSK'
      : sameWallet
        ? 'Both people paid from the same phone'
        : recent >= config.maxPerMonth
          ? 'More invitations than usual this month'
          : null;
  await Referral.updateOne(
    { id: referral.id },
    { $set: { orderId: order.id, ...(reason && { status: 'held', reason }) } },
    { session },
  );
  // Anything that looks like abuse waits for a person.
  if (!reason) await payReferral(referral.id, 'system:referrals', session);
}

async function earnPoints(order: OrderDoc, session: Tx): Promise<void> {
  const config = await configAt('loyalty');
  const points = config.on ? Math.floor((order.subtotal - order.discount) / config.shillingsPerPoint) : 0;
  if (points <= 0) return;
  await PointLot.create(
    [
      {
        accountId: order.customerId,
        orderId: order.id,
        earned: points,
        remaining: points,
        expiresAt: new Date(Date.now() + config.expiryDays * 86_400_000),
      },
    ],
    { session },
  );
  await PointMove.create(
    [{ accountId: order.customerId, change: points, kind: 'earned', orderId: order.id }],
    { session },
  );
}

/** Rewards for a delivered order, in the same transaction as the delivery. */
export async function rewardOrder(order: OrderDoc, session: Tx): Promise<void> {
  if (order.review || !(await Account.exists({ id: order.customerId, deletion: { $exists: false } }))) return;
  await earnPoints(order, session);
  await referralFor(order, session);
}

/** Takes back points for the refunded part, as far as they haven't been spent. */
export async function takeBackPoints(order: OrderDoc, refunded: number, session: Tx) {
  const lot = await PointLot.findOne({ orderId: order.id }).session(session);
  if (!lot || !order.total) return;
  const back = Math.min(lot.remaining, Math.ceil((lot.earned * refunded) / order.total));
  if (back <= 0) return;
  await PointLot.updateOne({ id: lot.id }, { $inc: { remaining: -back } }, { session });
  await PointMove.create(
    [{ accountId: order.customerId, change: -back, kind: 'refunded', orderId: order.id }],
    { session },
  );
}

export const pointsOf = async (accountId: string) => {
  const lots = await PointLot.find({ accountId, remaining: { $gt: 0 }, expiresAt: { $gt: new Date() } }).sort(
    {
      expiresAt: 1,
    },
  );
  return { balance: lots.reduce((n, l) => n + l.remaining, 0), lots };
};

/** Turns points into KIOSK credit, oldest points first. */
export async function redeemPoints(accountId: string, points: number): Promise<void> {
  const config = await configAt('loyalty');
  if (!config.on) throw new ApiError(409, 'LOYALTY_OFF', 'Points can’t be used at the moment.');
  if (points < config.minimumRedeem)
    throw new ApiError(400, 'TOO_FEW', `Use at least ${config.minimumRedeem} points at a time.`);
  await transaction(async (session) => {
    const lots = await PointLot.find({ accountId, remaining: { $gt: 0 }, expiresAt: { $gt: new Date() } })
      .sort({ expiresAt: 1 })
      .session(session);
    let left = points;
    for (const lot of lots) {
      const use = Math.min(left, lot.remaining);
      await PointLot.updateOne({ id: lot.id }, { $inc: { remaining: -use } }, { session });
      if (!(left -= use)) break;
    }
    if (left) throw new ApiError(409, 'NOT_ENOUGH', 'You don’t have that many points.');
    const [move] = await PointMove.create([{ accountId, change: -points, kind: 'redeemed' }], { session });
    const amount = points * config.pointValue;
    const key = `points:${move!.id}`;
    await moveCredit(accountId, amount, 'loyalty', key, session);
    await post(
      [
        {
          key,
          type: 'loyalty_reward',
          debit: 'loyalty_cost',
          credit: 'customer_credit',
          amount,
          accountId,
          reference: `${points} points`,
        },
      ],
      'system:loyalty',
      session,
    );
  });
}

export async function expirePoints(now = new Date()): Promise<number> {
  const lots = await PointLot.find({ remaining: { $gt: 0 }, expiresAt: { $lte: now } }).limit(500);
  for (const lot of lots)
    await transaction(async (session) => {
      const old = await PointLot.findOne({ id: lot.id, remaining: { $gt: 0 } })
        .session(session)
        .forUpdate();
      if (!old) return;
      await PointLot.updateOne({ id: old.id }, { $set: { remaining: 0 } }, { session });
      await PointMove.create(
        { accountId: old.accountId, change: -old.remaining, kind: 'expired' },
        { session },
      );
    });
  return lots.length;
}
