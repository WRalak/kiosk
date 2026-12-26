import {
  appealBody,
  disputableQuery,
  disputableResponse,
  disputeAppealBody,
  disputeBody,
  disputeMessageBody,
  madeResponse,
  objectId,
  okResponse,
  problemResponse,
  problemsResponse,
  standingResponse,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import {
  addTo,
  appealDispute,
  appealStanding,
  disputable,
  openDispute,
  problemOf,
  problemsOf,
  standingOf,
  withdraw,
} from '../services/disputes';
import { consume } from '../services/rate-limit';

/**
 * Disputes and appeals from the three apps. Somebody KIOSK has stopped can still read theirs, answer, and ask for a
 * decision to be looked at again; that is what these are for. Opening a new one needs an account in good standing.
 */
export function trustRoutes(api: Api, deps: Deps): void {
  const { signedIn, evenHeld } = guards(deps);
  const common = { tag: 'Disputes', security: 'session' as const, use: [evenHeld] };
  const id = z.object({ id: objectId });
  const me = (req: Request) => {
    const { account, activeRole } = auth(req);
    return [account, activeRole] as const;
  };
  /** Counted together, so nobody floods the people who answer. */
  const writes = (req: Request) => consume(`problem:${auth(req).account.id}`, 20, 3600);

  api.route({
    ...common,
    method: 'get',
    path: '/v1/me/standing',
    summary: 'What KIOSK has limited or paused for you, why, and whether you can appeal',
    response: standingResponse,
    handler: (_input, req) => standingOf(...me(req)),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/appeals',
    summary: 'Ask for limits on your account, or your shop or riding being paused, to be looked at again',
    status: 201,
    body: appealBody,
    response: madeResponse,
    handler: async ({ body }, req) => {
      await writes(req);
      const { id: made } = await appealStanding(...me(req), body.about, body.message);
      return { ok: true as const, id: made };
    },
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/me/disputes',
    summary: 'Your disputes and appeals, and what KIOSK asked you about',
    response: problemsResponse,
    handler: async (_input, req) => ({ problems: await problemsOf(...me(req)) }),
  });
  api.route({
    ...common,
    use: [signedIn],
    method: 'get',
    path: '/v1/me/disputes/orders',
    summary: 'What you can dispute: your orders in this role, and the reasons to choose from',
    query: disputableQuery,
    response: disputableResponse,
    handler: ({ query }, req) => disputable(...me(req), query.order),
  });
  api.route({
    ...common,
    use: [signedIn],
    method: 'post',
    path: '/v1/me/disputes',
    summary: 'Open a dispute. The order has to be yours in the role you are using.',
    status: 201,
    body: disputeBody,
    response: madeResponse,
    handler: async ({ body }, req) => {
      await writes(req);
      const { id: made } = await openDispute(deps, ...me(req), body);
      return { ok: true as const, id: made };
    },
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/me/disputes/:id',
    summary: 'One dispute or appeal: where it stands, what was said, and how it ended',
    params: id,
    response: problemResponse,
    handler: ({ params }, req) => problemOf(deps, ...me(req), params.id),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/disputes/:id/messages',
    summary: 'Add words, photos or papers. What was sent can’t be taken back.',
    params: id,
    body: disputeMessageBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await writes(req);
      await addTo(deps, ...me(req), params.id, body);
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/disputes/:id/withdraw',
    summary: 'Take a dispute back',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await withdraw(...me(req), params.id);
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/disputes/:id/appeal',
    summary: 'Ask for a decision to be looked at again, once, by somebody who didn’t make it',
    status: 201,
    params: id,
    body: disputeAppealBody,
    response: madeResponse,
    handler: async ({ params, body }, req) => {
      await writes(req);
      const { id: made } = await appealDispute(...me(req), params.id, body.message);
      return { ok: true as const, id: made };
    },
  });
}
