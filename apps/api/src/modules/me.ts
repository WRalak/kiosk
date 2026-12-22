import {
  applicationBody,
  deleteAccountBody,
  deleteAccountResponse,
  meResponse,
  switchRoleBody,
  updateMeBody,
} from '@kiosk/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Account, RoleGrant, Session } from '../models/identity';
import { deleteAccount, describeMe, openRole } from '../services/accounts';
import { apply, decide } from '../services/applications';
import { audit } from '../services/audit';
import { isReviewer } from '../services/orders';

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
    handler: async (_input, req) => describeMe(auth(req).account, auth(req).activeRole),
  });

  api.route({
    ...common,
    method: 'patch',
    path: '/v1/me',
    summary: 'Change name or email',
    body: updateMeBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account, activeRole } = auth(req);
      const updated = await Account.findByIdAndUpdate(
        account._id,
        {
          $set: { ...(body.name && { name: body.name }), ...(body.email && { email: body.email }) },
          ...(body.email === null && { $unset: { email: 1 } }),
        },
        { returnDocument: 'after' },
      ).orFail();
      return describeMe(updated, activeRole);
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
      const { account, sessionId } = auth(req);
      await openRole(account._id, body.role);
      await Session.updateOne({ _id: sessionId }, { $set: { activeRole: body.role } });
      await Account.updateOne({ _id: account._id }, { $set: { activeRole: body.role } });
      return describeMe(account, body.role);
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
      const { account, activeRole } = auth(req);
      if (!account.name) throw new ApiError(409, 'NAME_REQUIRED', 'Add your name before you apply.');
      await apply(account._id, body, isReviewer(deps, account.phone));
      return describeMe(account, activeRole);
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
      const { account, activeRole } = auth(req);
      const grant = await RoleGrant.findOne({ accountId: account._id, role: params.role });
      if (!grant) throw notFound('Application not found.');
      await decide(deps, grant._id, { decision: 'approve' }, undefined, (target, session) =>
        audit({ actor: 'test build', action: 'Approved application (test)', target, outcome: 'ok' }, session),
      );
      return describeMe(account, activeRole);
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
      return { ok: true as const, purgeAfter: (await deleteAccount(account._id)).toISOString() };
    },
  });
}
