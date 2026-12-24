import {
  applicationBody,
  deleteAccountBody,
  deleteAccountResponse,
  meResponse,
  switchRoleBody,
  updateMeBody,
} from '@kiosk/validation';
import type { Role } from '@kiosk/shared-types';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Account, RoleGrant, Session } from '../models/identity';
import { Consent } from '../models/care';
import { consentBody, supportBody, okResponse, pushTokenBody } from '@kiosk/validation';
import { Ticket } from '../models/payments';
import { consume } from '../services/rate-limit';
import { describeMe, openRole, saysYes } from '../services/accounts';
import { apply, decide } from '../services/applications';
import { audit } from '../services/audit';
import { isReviewer } from '../services/orders';
import { closeAccount } from '../services/privacy';

/** A session started in one app has nothing to do with the other two roles. */
function ownRoleOnly(app: Role | undefined, role: Role): void {
  if (app && app !== role)
    throw new ApiError(
      403,
      'OTHER_APP',
      `Open the KIOSK ${role[0]!.toUpperCase()}${role.slice(1)} app for this.`,
    );
}

export function meRoutes(api: Api, deps: Deps): void {
  const { signedIn } = guards(deps);
  const common: { tag: string; security: 'session'; use: RequestHandler[] } = {
    tag: 'Account',
    security: 'session',
    use: [signedIn],
  };

  api.route({
    ...common,
    method: 'get',
    path: '/v1/me',
    summary: 'The signed-in account and its roles',
    response: meResponse,
    handler: async (_input, req) => describeMe(auth(req).account, auth(req)),
  });

  api.route({
    ...common,
    method: 'patch',
    path: '/v1/me',
    summary: 'Change name or email',
    body: updateMeBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      const updated = await Account.findOneAndUpdate(
        { id: account.id },
        {
          $set: {
            ...(body.language && { language: body.language }),
            ...(body.name && { name: body.name }),
            ...(body.email && { email: body.email }),
          },
          ...(body.email === null && { $unset: { email: 1 } }),
        },
        {},
      ).orFail();
      return describeMe(updated, auth(req));
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/consents',
    summary: 'Say yes or no to offers and news. Each answer is kept, so there is proof of it.',
    body: consentBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      if ((await saysYes(account.id)) !== body.marketing)
        await Consent.create({
          accountId: account.id,
          kind: 'marketing',
          given: body.marketing,
          source: `${auth(req).app ?? 'customer'} app`,
        });
      return describeMe(account, auth(req));
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/me/push',
    summary: 'Turn push notifications on for this app on this phone, or off',
    body: pushTokenBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account, activeRole, sessionId } = auth(req);
      // A phone passed to someone else must not keep getting the old owner's updates.
      if (body.token)
        await Session.updateMany(
          { pushToken: body.token, id: { $ne: sessionId } },
          { $unset: { pushToken: 1 } },
        );
      await Session.updateOne(
        { id: sessionId },
        body.token ? { $set: { pushToken: body.token ?? undefined } } : { $unset: { pushToken: 1 } },
      );
      return describeMe(account, { activeRole, pushToken: body.token ?? undefined });
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/support',
    summary: 'Write to KIOSK support, or dispute a payout or an order',
    status: 201,
    body: supportBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { account, activeRole } = auth(req);
      await consume(`support:${account.id}`, 10, 3600);
      await Ticket.create({
        accountId: account.id,
        message: body.message,
        role: activeRole,
        kind: body.dispute ? 'dispute' : 'support',
        ...(body.orderId && { orderId: body.orderId }),
      });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/role',
    summary: 'Switch to another approved role',
    body: switchRoleBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account, sessionId, app, pushToken } = auth(req);
      ownRoleOnly(app, body.role);
      await openRole(account.id, body.role);
      await Session.updateOne({ id: sessionId }, { $set: { activeRole: body.role } });
      await Account.updateOne({ id: account.id }, { $set: { activeRole: body.role } });
      return describeMe(account, { activeRole: body.role, pushToken });
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/applications',
    summary: 'Apply for the business or rider role',
    status: 201,
    body: applicationBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, body.role);
      if (!account.name) throw new ApiError(409, 'NAME_REQUIRED', 'Add your name before you apply.');
      await apply(account.id, body, isReviewer(deps, account.phone), deps.storage);
      return describeMe(account, auth(req));
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/applications/:role/test-approve',
    summary: 'Approve your own application. Test builds only; production refuses it.',
    params: z.object({ role: z.enum(['business', 'rider']) }),
    response: meResponse,
    handler: async ({ params }, req) => {
      if (deps.env.KIOSK_ENV === 'production') throw forbidden('Not available.');
      const { account, app } = auth(req);
      ownRoleOnly(app, params.role);
      const grant = await RoleGrant.findOne({ accountId: account.id, role: params.role });
      if (!grant) throw notFound('Application not found.');
      await decide(deps, grant.id, { decision: 'approve' }, undefined, (target, session) =>
        audit({ actor: 'test build', action: 'Approved application (test)', target, outcome: 'ok' }, session),
      );
      return describeMe(account, auth(req));
    },
  });

  api.route({
    ...common,
    method: 'delete',
    path: '/v1/me',
    summary: 'Delete the account and every role on it',
    body: deleteAccountBody,
    response: deleteAccountResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      if (body.confirmPhone !== account.phone)
        throw new ApiError(400, 'PHONE_MISMATCH', 'That isn’t the phone number on this account.');
      const purgeAfter = await closeAccount(deps, account);
      return { ok: true as const, purgeAfter: purgeAfter.toISOString() };
    },
  });
}
