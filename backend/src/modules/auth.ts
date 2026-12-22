import {
  okResponse,
  OTP_RESEND_SECONDS,
  requestOtpBody,
  requestOtpResponse,
  verifyOtpBody,
  verifyOtpResponse,
} from '@kiosk/shared';
import type { Request } from 'express';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Session } from '../models/identity';
import { createSession, describeMe, findOrCreateAccount } from '../services/accounts';
import { checkOtp, requestOtp } from '../services/otp';
import { deviceOf } from '../middleware/device';

const callerOf = (req: Request, phone: string) => ({
  phone,
  ip: req.ip ?? 'unknown',
  device: deviceOf(req),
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
      await checkOtp(deps, callerOf(req, body.phone), body.code);
      const { account, isNew } = await findOrCreateAccount(body.phone);
      const { token, expiresAt, activeRole } = await createSession(deps, account, body.device);
      return {
        token,
        expiresAt: expiresAt.toISOString(),
        isNew,
        me: await describeMe(account, activeRole),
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
      await Session.deleteOne({ _id: auth(req).sessionId });
      return { ok: true as const };
    },
  });
}
