import type { Category } from '@kiosk/shared-types';
import type { PLANS } from '@kiosk/validation';
import type { AdPlacement } from '@kiosk/validation';
import type { Types } from 'mongoose';
import mongoose, { type ClientSession } from 'mongoose';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { AdEvent, Campaign, Subscription } from '../models/finance';
import { Business } from '../models/marketplace';
import { configAt } from './config';
import { balance, lockPayee, post } from './ledger';

const DAY = 86_400_000;
const REAL = { simulated: { $ne: true } };

/** Businesses pay from what KIOSK owes them, so nothing is charged that they haven't earned. */
async function requireBalance(businessId: Types.ObjectId, amount: number, session: ClientSession) {
  await lockPayee(businessId, session);
  if ((await balance('business_payable', { businessId, ...REAL }, session)) < amount)
    throw new ApiError(409, 'LOW_BALANCE', 'The business’s KIOSK balance doesn’t cover this yet.');
}

export async function decideCampaign(
  id: string,
  decision: { approve: boolean; note?: string | undefined },
  actor: string,
  session: ClientSession,
) {
  const campaign = await Campaign.findOneAndUpdate(
    { _id: id, status: 'review' },
    {
      $set: {
        status: decision.approve ? 'approved' : 'refused',
        ...(decision.note && { note: decision.note }),
      },
    },
    { session, returnDocument: 'after' },
  );
  if (!campaign) throw new ApiError(409, 'ALREADY_DECIDED', 'This campaign has already been decided.');
  if (decision.approve) {
    if (!(await configAt('ads')).on) throw new ApiError(409, 'ADS_OFF', 'Advertising is switched off.');
    if (campaign.endsAt <= new Date()) throw new ApiError(409, 'ENDED', 'These dates have already passed.');
    await requireBalance(campaign.businessId, campaign.budget, session);
    await post(
      [
        {
          key: `ad:${campaign._id}`,
          type: 'ad_payment',
          debit: 'business_payable',
          credit: 'ads_prepaid',
          amount: campaign.budget,
          businessId: campaign.businessId,
          reference: campaign.title,
        },
      ],
      actor,
      session,
    );
  }
  return campaign;
}

/** Books the used part of a paid campaign as revenue, and gives the rest back if it stopped early. */
async function closeCampaign(
  campaign: InstanceType<typeof Campaign>,
  now: Date,
  actor: string,
  session: ClientSession,
) {
  const whole = campaign.endsAt.getTime() - campaign.startsAt.getTime();
  const run = Math.min(Math.max(now.getTime() - campaign.startsAt.getTime(), 0), whole);
  const used = Math.round((campaign.budget * run) / whole);
  const base = {
    type: 'ad_payment' as const,
    debit: 'ads_prepaid' as const,
    businessId: campaign.businessId,
    reference: campaign.title,
  };
  await post(
    [
      { ...base, key: `ad-used:${campaign._id}`, credit: 'ad_revenue', amount: used },
      { ...base, key: `ad-back:${campaign._id}`, credit: 'business_payable', amount: campaign.budget - used },
    ],
    actor,
    session,
  );
}

export async function stopCampaign(
  filter: object,
  actor: string,
  session: ClientSession,
): Promise<InstanceType<typeof Campaign>> {
  const now = new Date();
  const campaign = await Campaign.findOneAndUpdate(
    { ...filter, status: { $in: ['review', 'approved'] }, endsAt: { $gt: now } },
    { $set: { status: 'stopped' } },
    { session },
  );
  if (!campaign) throw new ApiError(409, 'NOT_RUNNING', 'This campaign isn’t running.');
  if (campaign.status === 'approved') await closeCampaign(campaign, now, actor, session);
  return campaign;
}

export async function settleCampaigns(now = new Date()): Promise<void> {
  const ended = await Campaign.find({ status: 'approved', endsAt: { $lte: now }, settled: { $ne: true } });
  for (const { _id } of ended)
    await mongoose.connection.transaction(async (session) => {
      const campaign = await Campaign.findOneAndUpdate(
        { _id, settled: { $ne: true } },
        { $set: { settled: true } },
        { session },
      );
      if (campaign) await closeCampaign(campaign, now, 'system:ads', session);
    });
}

/** Campaigns to show now, with a view counted for each. */
export async function adsFor(deps: Deps, placement: AdPlacement, viewer: string, category?: Category) {
  if (!(await configAt('ads')).on) return [];
  const now = new Date();
  // Only adverts the person will really be shown may count as seen.
  const shown = await Business.find({ status: 'active', ...(category && { category }) }).distinct('_id');
  const live = await Campaign.find({
    businessId: { $in: shown },
    placement,
    status: 'approved',
    startsAt: { $lte: now },
    endsAt: { $gt: now },
  }).limit(10);
  for (const c of live) await countAd(deps, c._id, 'impressions', viewer);
  return live;
}

export async function countAd(
  deps: Deps,
  campaignId: Types.ObjectId,
  what: 'impressions' | 'clicks',
  viewer: string,
): Promise<void> {
  const hour = Math.floor(Date.now() / 3_600_000);
  const key = `${campaignId}:${what}:${hour}:${deps.vault.hash('ad-viewer', viewer)}`;
  try {
    await AdEvent.create({ key, at: new Date() });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return;
    throw err;
  }
  await Campaign.updateOne({ _id: campaignId, status: 'approved' }, { $inc: { [what]: 1 } });
}

const monthAfter = (d: Date) => new Date(d.getTime() + 30 * DAY);

async function charge(
  businessId: Types.ObjectId,
  plan: string,
  price: number,
  at: Date,
  actor: string,
  session: ClientSession,
) {
  await requireBalance(businessId, price, session);
  await post(
    [
      {
        key: `plan:${businessId}:${at.toISOString().slice(0, 10)}:${plan}`,
        type: 'subscription_payment',
        debit: 'business_payable',
        credit: 'subscription_revenue',
        amount: price,
        businessId,
        reference: `${plan} plan, 30 days`,
      },
    ],
    actor,
    session,
  );
}

/** Starts a plan. `price` is given only by staff, for terms agreed with one business. */
export async function choosePlan(
  businessId: Types.ObjectId,
  plan: (typeof PLANS)[number],
  actor: string,
  agreedPrice?: number,
): Promise<void> {
  const config = await configAt('subscriptions');
  if (!config.on)
    throw new ApiError(409, 'PLANS_OFF', 'Plans aren’t available yet. Everything you need is free.');
  const price = agreedPrice ?? config[plan].price;
  if (price === null) throw new ApiError(409, 'AGREE_PRICE', 'Talk to KIOSK about this plan.');
  const now = new Date();
  await mongoose.connection.transaction(async (session) => {
    const current = await Subscription.findOne({ businessId }).session(session);
    // Moving down takes effect when the paid month ends; there is nothing to refund.
    if (current && current.plan !== 'free' && plan === 'free') {
      await Subscription.updateOne({ businessId }, { $set: { status: 'cancelling' } }, { session });
      return;
    }
    if (current?.plan === plan && current.status === 'active') return;
    if (price) await charge(businessId, plan, price, now, actor, session);
    await Subscription.updateOne(
      { businessId },
      {
        $set: { plan, price, status: 'active', ...(price && { renewsAt: monthAfter(now) }) },
        ...(!price && { $unset: { renewsAt: 1 } }),
      },
      { upsert: true, session },
    );
  });
}

/** Renews paid plans. A business that can't cover the next month goes back to Free, never into debt. */
export async function renewSubscriptions(now = new Date()): Promise<void> {
  const due = await Subscription.find({ plan: { $ne: 'free' }, renewsAt: { $lte: now } });
  const { on } = await configAt('subscriptions', now);
  for (const s of due) {
    const free = () =>
      Subscription.updateOne(
        { _id: s._id, renewsAt: s.renewsAt! },
        { $set: { plan: 'free', price: 0, status: 'active' }, $unset: { renewsAt: 1 } },
      );
    if (!on || s.status === 'cancelling') {
      await free();
      continue;
    }
    try {
      await mongoose.connection.transaction(async (session) => {
        const mine = await Subscription.updateOne(
          { _id: s._id, renewsAt: s.renewsAt! },
          { $set: { renewsAt: monthAfter(s.renewsAt!) } },
          { session },
        );
        if (mine.modifiedCount)
          await charge(s.businessId, s.plan, s.price, s.renewsAt!, 'system:plans', session);
      });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      await free();
    }
  }
}
