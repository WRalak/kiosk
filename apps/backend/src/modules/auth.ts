import { OTP_RESEND_SECONDS, type Role } from '@kiosk/shared-types';
import {
  logoutOthersResponse,
  okResponse,
  refreshBody,
  refreshResponse,
  requestOtpBody,
  requestOtpResponse,
  verifyOtpBody,
  verifyOtpResponse,
} from '@kiosk/validation';
import type { Request } from 'express';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import {
  createSession,
  describeMe,
  endSessions,
  findOrCreateAccount,
  refreshSession,
} from '../services/accounts';
import { notify } from '../services/notify';
import { knows } from '../services/sign-in-guard';
import { checkOtp, requestOtp } from '../services/otp';
import { deviceOf } from '../middleware/device';

const callerOf = (req: Request, phone: string) => ({
  phone,
  ip: req.ip ?? 'unknown',
  device: deviceOf(req),
});

const newSignIn = (app?: Role) => ({
  title: 'New sign-in to KIOSK',
  body: `Your number was used to sign in to ${app ? `KIOSK ${app[0]!.toUpperCase()}${app.slice(1)}` : 'KIOSK'}. Not you? Tap to sign it out.`,
  path: '/privacy',
});

export function authRoutes(api: Api, deps: Deps): void {
  const { signedIn } = guards(deps);

  api.route({
    method: 'post',
    path: '/v1/auth/otp',
    summary: 'Send a sign-in code by SMS',
    tag: 'Auth',
    security: 'public',
    body: requestOtpBody,
    response: requestOtpResponse,
    handler: async ({ body }, req) => {
      await requestOtp(deps, callerOf(req, body.phone));
      return { phone: body.phone, resendAfter: OTP_RESEND_SECONDS };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/auth/verify',
    summary: 'Check the code and start a session',
    tag: 'Auth',
    security: 'public',
    body: verifyOtpBody,
    response: verifyOtpResponse,
    handler: async ({ body }, req) => {
      const caller = callerOf(req, body.phone);
      const familiar = await knows(deps, caller);
      await checkOtp(deps, caller, body.code);
      const { account, isNew } = await findOrCreateAccount(body.phone);
      // Only reaches phones that already get this person's notifications.
      if (!isNew && !familiar)
        deps.background(
          notify(deps, [account._id], newSignIn(body.app), { to: 'all', sms: false }),
          'New phone notice',
        );
      const { device, app } = body;
      const { token, refreshToken, expiresAt, activeRole } = await createSession(deps, account, {
        ...(device && { device }),
        ...(app && { app }),
      });
      return {
        token,
        refreshToken,
        expiresAt: expiresAt.toISOString(),
        isNew,
        me: await describeMe(account, { activeRole }),
      };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/auth/logout',
    summary: 'End this session',
    tag: 'Auth',
    security: 'session',
    use: [signedIn],
    response: okResponse,
    handler: async (_input, req) => {
      await endSessions(deps, { _id: auth(req).sessionId });
      return { ok: true as const };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/auth/refresh',
    summary: 'Swap a refresh key for new keys. Each works once; a copied one ends the session.',
    tag: 'Auth',
    security: 'public',
    body: refreshBody,
    response: refreshResponse,
    handler: async ({ body }) => refreshSession(deps, body.refreshToken),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/logout-others',
    summary: 'Sign out of every other phone and every other KIOSK app',
    tag: 'Auth',
    security: 'session',
    use: [signedIn],
    response: logoutOthersResponse,
    handler: async (_input, req) => {
      const { account, sessionId } = auth(req);
      const signedOut = await endSessions(deps, { accountId: account._id, _id: { $ne: sessionId } });
      return { ok: true as const, signedOut };
    },
  });
}
