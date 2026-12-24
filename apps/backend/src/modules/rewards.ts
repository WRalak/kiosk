import { redeemBody, rewardsResponse, useReferralBody } from '@kiosk/validation';
import type { Request } from 'express';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { CreditMove, PointMove, Referral } from '../models/finance';
import { Account } from '../models/identity';
import { Order } from '../models/marketplace';
import { configAt } from '../services/config';
import { consume } from '../services/rate-limit';
import { pointsOf, redeemPoints, referralCode, useReferral } from '../services/rewards';

export function rewardRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = {
    tag: 'Customer',
    security: 'session',
    use: requireRole('customer'),
    response: rewardsResponse,
  } as const;

  const show = async (req: Request) => {
    const account = await Account.findById(auth(req).account._id).orFail();
    const accountId = account._id;
    const [referral, loyalty, points, code, used, ordered, invited, rewarded, credits, moves] =
      await Promise.all([
        configAt('referral'),
        configAt('loyalty'),
        pointsOf(accountId),
        referralCode(account),
        Referral.exists({ friendId: accountId }),
        Order.exists({ customerId: accountId }),
        Referral.countDocuments({ referrerId: accountId }),
        Referral.countDocuments({ referrerId: accountId, status: 'rewarded' }),
        CreditMove.find({ accountId }).sort({ createdAt: -1 }).limit(30),
        PointMove.find({ accountId }).sort({ createdAt: -1 }).limit(30),
      ]);
    return {
      credit: account.credit,
      referral: {
        on: referral.on,
        code,
        youGet: referral.referrerReward,
        theyGet: referral.friendReward,
        minimumOrder: referral.minimumOrder,
        canEnterCode: referral.on && !used && !ordered,
        invited,
        rewarded,
      },
      points: {
        on: loyalty.on,
        balance: points.balance,
        pointValue: loyalty.pointValue,
        minimumRedeem: loyalty.minimumRedeem,
        shillingsPerPoint: loyalty.shillingsPerPoint,
        nextExpiry: points.lots[0]?.expiresAt.toISOString() ?? null,
      },
      history: [
        ...credits.map((m) => ({ m, unit: 'credit' as const })),
        ...moves.map((m) => ({ m, unit: 'points' as const })),
      ]
        .sort((a, b) => b.m.createdAt.getTime() - a.m.createdAt.getTime())
        .slice(0, 30)
        .map(({ m, unit }) => ({
          id: String(m._id),
          unit,
          change: m.change,
          kind: m.kind,
          at: m.createdAt.toISOString(),
        })),
    };
  };

  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/rewards',
    summary: 'KIOSK credit, points and the invitation code',
    handler: async (_input, req) => show(req),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/rewards/referral',
    summary: 'Enter a friend’s invitation code, before the first order',
    body: useReferralBody,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      await consume(`referral:${account._id}`, 10, 3600);
      await useReferral(deps, account, body.code);
      return show(req);
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/rewards/redeem',
    summary: 'Turn points into KIOSK credit',
    body: redeemBody,
    handler: async ({ body }, req) => {
      await redeemPoints(auth(req).account._id, body.points);
      return show(req);
    },
  });
}
