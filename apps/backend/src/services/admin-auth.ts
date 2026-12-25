import { randomInt } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { Deps } from '../app';
import { ApiError } from '../http/errors';
import { AdminSession, AdminUser, AuditLog, type AdminUserDoc } from '../models/admin';
import { audit } from './audit';
import { matchTotp, newToken, newTotpSecret, type Vault } from './crypto';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const SESSION_MS = 8 * 3_600_000;
/** How long a new password can be used to set up an authenticator. */
const SET_UP_MS = 24 * 3_600_000;
/** Kept apart in the audit log, so Pulse can say so. It blocks nobody: phone networks change addresses often. */
export const NEW_PLACE = 'Signed in from an address not seen before';

// Argon2id with OWASP's recommended cost.
export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });

/** Checked when the email is unknown, so timing doesn't reveal which addresses are staff. */
let decoy: Promise<string> | undefined;

/** No signs that end a double-click, and nothing that looks like something else. 24 of them are 120 bits. */
const EASY = 'abcdefghijkmnpqrstuvwxyz23456789';
/** A password for someone who has to set up their authenticator. The key made here is never shown to anyone. */
export async function freshLogin(vault: Vault, chosen?: string) {
  const password = chosen ?? Array.from({ length: 24 }, () => EASY[randomInt(EASY.length)]).join('');
  return {
    password,
    stored: {
      passwordHash: await hashPassword(password),
      totpSecret: vault.encrypt(newTotpSecret()),
      lastTotpStep: 0,
      failedAttempts: 0,
      setUpUntil: new Date(Date.now() + SET_UP_MS),
    },
  };
}

type Login = { email: string; password: string };
type Known = NonNullable<Awaited<ReturnType<typeof withSecrets>>>;
const withSecrets = (email: string) => AdminUser.findOne({ email }).select('+passwordHash +totpSecret');

/** Checks the password, counts the attempt and locks after five. `accept` checks the rest and says what was wrong. */
async function attempt(
  input: Login,
  ip: string | undefined,
  what: string,
  message: string,
  accept: (user: Known, now: Date) => Promise<string | null>,
): Promise<Known> {
  // One message for every failure, including a locked account.
  const refuse = async (reason: string, actorRole?: string): Promise<never> => {
    await audit({
      actor: input.email,
      actorRole,
      action: `${what} failed: ${reason}`,
      target: 'admin console',
      ip,
      outcome: 'failed',
    });
    throw new ApiError(401, 'SIGN_IN_FAILED', message);
  };

  const known = await withSecrets(input.email);
  if (!known?.active) {
    await verify(await (decoy ??= hashPassword(newToken())), input.password);
    return refuse('unknown account');
  }

  // Take one of the five attempts before checking anything, so parallel guesses can't exceed the limit.
  const now = new Date();
  await AdminUser.updateOne(
    { id: known.id, lockedUntil: { $lte: now } },
    { $set: { failedAttempts: 0 }, $unset: { lockedUntil: 1 } },
  );
  const taken = await AdminUser.findOneAndUpdate(
    { id: known.id, failedAttempts: { $lt: MAX_FAILURES }, lockedUntil: { $exists: false } },
    { $inc: { failedAttempts: 1 } },
    {},
  );
  if (!taken) return refuse('locked', known.role);

  const wrong = (await verify(known.passwordHash, input.password))
    ? await accept(known, now)
    : 'wrong password';
  if (wrong) {
    if (taken.failedAttempts >= MAX_FAILURES)
      await AdminUser.updateOne(
        { id: known.id },
        { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
      );
    return refuse(wrong, known.role);
  }
  return known;
}

/** The first time only: a new key for the authenticator app, for whoever has the password they were given.
 *  Each look replaces the key, so one that somebody else saw stops working. */
export async function adminSetUp(deps: Deps, input: Login, ip: string | undefined) {
  const key = newTotpSecret();
  const user = await attempt(
    input,
    ip,
    'Setting up an authenticator',
    'Wrong email or password, or this account is locked or already set up.',
    async ({ id }, now) => {
      // Checked in the same step as the change, so it can't happen after a sign-in has closed it.
      const done = await AdminUser.updateOne(
        { id, setUpUntil: { $gt: now } },
        {
          $set: { totpSecret: deps.vault.encrypt(key), lastTotpStep: 0, failedAttempts: 0 },
          $unset: { lockedUntil: 1 },
        },
      );
      return done.matchedCount === 1 ? null : 'already set up, or too late';
    },
  );
  await audit({
    actor: user.email,
    actorRole: user.role,
    action: 'Was shown a new authenticator key',
    target: 'admin console',
    ip,
    outcome: 'ok',
  });
  return {
    key,
    url: `otpauth://totp/KIOSK%20Admin:${encodeURIComponent(user.email)}?secret=${key}&issuer=KIOSK%20Admin`,
  };
}

export async function adminSignIn(
  deps: Deps,
  input: Login & { code?: string | undefined },
  ip: string | undefined,
): Promise<{ token: string; expiresAt: Date; user: AdminUserDoc }> {
  const user = await attempt(
    input,
    ip,
    'Sign-in',
    'Wrong email, password or code, or the account is locked.',
    async ({ id, totpSecret, lastTotpStep }) => {
      if (deps.env.ADMIN_SKIP_CODE && deps.env.KIOSK_ENV === 'development') {
        await AdminUser.updateOne({ id }, { $set: { failedAttempts: 0 }, $unset: { lockedUntil: 1 } });
        return null;
      }
      if (!input.code) return 'no code';
      const step = matchTotp(deps.vault.decrypt(totpSecret), input.code, lastTotpStep);
      if (step === null) return 'wrong code';
      // The filter means one code can only ever sign in once, and never with a key that was just replaced.
      const done = await AdminUser.updateOne(
        { id, totpSecret, lastTotpStep: { $lt: step } },
        { $set: { failedAttempts: 0, lastTotpStep: step }, $unset: { lockedUntil: 1, setUpUntil: 1 } },
      );
      return done.matchedCount === 1 ? null : 'wrong code';
    },
  );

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
