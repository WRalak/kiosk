import { hash, verify } from '@node-rs/argon2';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { AdminSession, AdminUser, AuditLog, type AdminUserDoc } from '../models/admin';
import { audit } from './audit';
import { matchTotp, newToken } from './crypto';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const SESSION_MS = 8 * 3_600_000;
/** Kept apart in the audit log, so Pulse can say so. It blocks nobody: phone networks change addresses often. */
export const NEW_PLACE = 'Signed in from an address not seen before';

// Argon2id with OWASP's recommended cost.
export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });

/** Checked when the email is unknown, so timing doesn't reveal which addresses are staff. */
let decoy: Promise<string> | undefined;

export async function adminSignIn(
  deps: Deps,
  input: { email: string; password: string; code: string },
  ip: string | undefined,
): Promise<{ token: string; expiresAt: Date; user: AdminUserDoc }> {
  // One message for every failure, including a locked account.
  const refuse = async (reason: string, actorRole?: string): Promise<never> => {
    await audit({
      actor: input.email,
      actorRole,
      action: `Sign-in failed: ${reason}`,
      target: 'admin console',
      ip,
      outcome: 'failed',
    });
    throw new ApiError(401, 'SIGN_IN_FAILED', 'Wrong email, password or code, or the account is locked.');
  };

  const user = await AdminUser.findOne({ email: input.email }).select('+passwordHash +totpSecret');
  if (!user?.active) {
    await verify(await (decoy ??= hashPassword(newToken())), input.password);
    return refuse('unknown account');
  }

  // Take one of the five attempts before checking anything, so parallel guesses can't exceed the limit.
  const now = new Date();
  await AdminUser.updateOne(
    { id: user.id, lockedUntil: { $lte: now } },
    { $set: { failedAttempts: 0 }, $unset: { lockedUntil: 1 } },
  );
  const attempt = await AdminUser.findOneAndUpdate(
    { id: user.id, failedAttempts: { $lt: MAX_FAILURES }, lockedUntil: { $exists: false } },
    { $inc: { failedAttempts: 1 } },
    {},
  );
  if (!attempt) return refuse('locked', user.role);

  const passwordOk = await verify(user.passwordHash, input.password);
  const step = matchTotp(deps.vault.decrypt(user.totpSecret), input.code, attempt.lastTotpStep);
  // The filter on lastTotpStep means one code can only ever sign in once.
  const accepted =
    passwordOk && step !== null
      ? await AdminUser.updateOne(
          { id: user.id, lastTotpStep: { $lt: step } },
          { $set: { failedAttempts: 0, lastTotpStep: step }, $unset: { lockedUntil: 1 } },
        )
      : null;
  if (accepted?.matchedCount !== 1) {
    if (attempt.failedAttempts >= MAX_FAILURES)
      await AdminUser.updateOne(
        { id: user.id },
        { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
      );
    return refuse(passwordOk ? 'wrong code' : 'wrong password', user.role);
  }

  const before = { actor: user.email, action: { $in: ['Signed in', NEW_PLACE] }, outcome: 'ok' as const };
  const usual =
    !ip || (await AuditLog.exists({ ...before, ip })) || !(await AuditLog.exists(before))
      ? 'Signed in'
      : NEW_PLACE;
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await AdminSession.create({
    tokenHash: deps.vault.hash('admin-session', token),
    adminUserId: user.id,
    expiresAt,
    ip,
  });
  await audit({
    actor: user.email,
    actorRole: user.role,
    action: usual,
    target: 'admin console',
    ip,
    outcome: 'ok',
  });
  return { token, expiresAt, user };
}
