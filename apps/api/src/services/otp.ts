import { OTP_RESEND_SECONDS, TEST_OTP } from '@kiosk/shared';
import type { Deps } from '../app';
import { ApiError, tooMany } from '../http/errors';
import { OtpCode } from '../models/identity';
import { newOtp, safeEqual } from './crypto';
import { consume } from './rate-limit';

const EXPIRY_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const HOUR = 3600;

function reviewLogin({ env }: Deps, phone: string) {
  const login = env.REVIEW_LOGINS.find((r) => r.phone === phone);
  return login && login.expiresAt > new Date() ? login : undefined;
}

export async function requestOtp(deps: Deps, phone: string, ip: string): Promise<void> {
  // Many phones on one mobile network share an address.
  await consume(`otp-ip:${ip}`, 100, HOUR);

  const now = new Date();
  const existing = await OtpCode.findOne({ phone });
  if (existing) {
    const wait = OTP_RESEND_SECONDS - Math.floor((now.getTime() - existing.lastSentAt.getTime()) / 1000);
    if (wait > 0) throw tooMany(wait, `Wait ${wait} seconds before asking for another code.`);
  }
  await consume(`otp-phone:${phone}`, 5, HOUR);

  const review = reviewLogin(deps, phone);
  const code = review?.code ?? newOtp();
  const fresh = {
    codeHash: deps.vault.hash('otp', `${phone}:${code}`),
    attempts: 0,
    expiresAt: new Date(now.getTime() + EXPIRY_MS),
    lastSentAt: now,
  };
  try {
    // The filter repeats the resend rule, so two requests at once can't both send.
    const cutoff = new Date(now.getTime() - OTP_RESEND_SECONDS * 1000);
    await OtpCode.updateOne({ phone, lastSentAt: { $lte: cutoff } }, { $set: fresh }, { upsert: true });
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      throw tooMany(OTP_RESEND_SECONDS, 'We’ve just sent you a code. Check your messages.');
    throw err;
  }
  if (review) return;

  try {
    await deps.sms.send(phone, `${code} is your KIOSK code. It expires in 5 minutes. Never share it.`);
  } catch (err) {
    deps.logger.error({ err }, 'Sign-in SMS failed');
    await OtpCode.deleteOne({ phone, codeHash: fresh.codeHash });
    throw new ApiError(502, 'SMS_FAILED', 'We couldn’t send the code. Try again in a moment.');
  }
}

/** Uses up the code, or throws. An attempt is counted before the code is compared. */
export async function checkOtp(deps: Deps, phone: string, code: string): Promise<void> {
  const wrong = () =>
    new ApiError(400, 'WRONG_CODE', 'That code is wrong or has expired. Ask for a new one.');
  const record = await OtpCode.findOneAndUpdate(
    { phone, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!record) throw wrong();

  const testCode = deps.env.KIOSK_ENV !== 'production' && code === TEST_OTP;
  if (!testCode && !safeEqual(record.codeHash, deps.vault.hash('otp', `${phone}:${code}`))) throw wrong();

  // One winner if the same code arrives twice at once.
  const used = await OtpCode.deleteOne({ _id: record._id, codeHash: record.codeHash });
  if (used.deletedCount !== 1) throw wrong();
}
