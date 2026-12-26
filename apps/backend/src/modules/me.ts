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
import { Account, Session } from '../models/identity';
import { Consent } from '../models/care';
import {
  consentBody,
  noticesResponse,
  okResponse,
  pushTokenBody,
  registrationParams,
  registrationResponse,
  saveRegistrationBody,
  supportBody,
} from '@kiosk/validation';
import { Ticket } from '../models/payments';
import { consume } from '../services/rate-limit';
import { describeMe, openRole, saysYes } from '../services/accounts';
import { apply, approveInTest, dropChange, saveDraft, submit } from '../services/applications';
import { registrationsOf } from '../services/registration-view';
import { Notice } from '../models/registration';
import { audit } from '../services/audit';
import { disputable, openDispute } from '../services/disputes';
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
      if (body.orderId && !(await disputable(account, activeRole, body.orderId)).orders.length)
        throw notFound('Order not found.');
      // Apps from before disputes had a page of their own still send them here.
      if (body.dispute)
        await openDispute(deps, account, activeRole, { ...body, category: 'other', files: [] });
      else
        await Ticket.create({
          accountId: account.id,
          message: body.message,
          role: activeRole,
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

  // ---- Registration ----
  const roleParam = registrationParams.pick({ role: true });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/me/registration/:role',
    summary: 'Your own registration: what you filled in, where it stands and its history',
    params: roleParam,
    response: registrationResponse,
    handler: async ({ params }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, params.role);
      return registrationsOf(deps.vault, account.id, params.role);
    },
  });
  api.route({
    ...common,
    method: 'put',
    path: '/v1/me/registration/:role/:kind',
    summary: 'Save the form as it is now, to go on with later on any phone. It isn’t sent to anyone.',
    params: registrationParams,
    body: saveRegistrationBody,
    response: registrationResponse,
    handler: async ({ params, body }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, params.role);
      await consume(`registration:${account.id}`, 200, 3600);
      await saveDraft(deps, account.id, params.role, params.kind, body);
      return registrationsOf(deps.vault, account.id, params.role);
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/registration/:role/:kind/submit',
    summary: 'Send the saved form to KIOSK. The role stays shut until staff approve it.',
    params: registrationParams,
    response: registrationResponse,
    handler: async ({ params }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, params.role);
      if (!account.name) throw new ApiError(409, 'NAME_REQUIRED', 'Add your name before you apply.');
      await submit(deps, account, params.role, params.kind, isReviewer(deps, account.phone));
      return registrationsOf(deps.vault, account.id, params.role);
    },
  });
  api.route({
    ...common,
    method: 'delete',
    path: '/v1/me/registration/:role/change',
    summary: 'Drop new details that aren’t being checked. The approved ones stay as they are.',
    params: roleParam,
    response: registrationResponse,
    handler: async ({ params }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, params.role);
      await dropChange(deps, account.id, params.role);
      return registrationsOf(deps.vault, account.id, params.role);
    },
  });
  const noticesOf = async (accountId: string, app: Role) => {
    const [found, unread] = await Promise.all([
      Notice.find({ accountId, app }).sort({ createdAt: -1, id: -1 }).limit(50),
      Notice.count({ accountId, app, readAt: { $exists: false } }),
    ]);
    return {
      unread,
      notices: found.map((n) => ({
        id: n.id,
        at: n.createdAt.toISOString(),
        title: n.title,
        body: n.body,
        path: n.path ?? null,
        read: Boolean(n.readAt),
      })),
    };
  };
  api.route({
    ...common,
    method: 'get',
    path: '/v1/me/notices',
    summary: 'Messages from KIOSK kept in this app, newest first',
    response: noticesResponse,
    handler: async (_input, req) => noticesOf(auth(req).account.id, auth(req).app ?? auth(req).activeRole),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/notices/read',
    summary: 'Mark every message in this app as read',
    response: noticesResponse,
    handler: async (_input, req) => {
      const { account, app, activeRole } = auth(req);
      await Notice.updateMany(
        { accountId: account.id, app: app ?? activeRole, readAt: { $exists: false } },
        { $set: { readAt: new Date() } },
      );
      return noticesOf(account.id, app ?? activeRole);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/me/applications',
    summary: 'Apply with the short form of older apps. Newer ones use /v1/me/registration.',
    status: 201,
    body: applicationBody,
    response: meResponse,
    handler: async ({ body }, req) => {
      const { account, app } = auth(req);
      ownRoleOnly(app, body.role);
      if (!account.name) throw new ApiError(409, 'NAME_REQUIRED', 'Add your name before you apply.');
      await apply(deps, account, body, isReviewer(deps, account.phone));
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
      await approveInTest(deps, account.id, params.role, (target, session) =>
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
