import { randomInt } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { Deps } from '../app';
import { ApiError, unauthenticated } from '../http/errors';
import type { Wherefrom } from '../middleware/auth';
import { AdminSession, AdminSignIn, AdminUser, AuditLog, type AdminUserDoc } from '../models/admin';
import { audit } from './audit';
import { matchTotp, newToken, newTotpSecret, type Vault } from './crypto';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const SESSION_MS = 8 * 3_600_000;
/** How long a new password can be used to set up an authenticator. */
const SET_UP_MS = 24 * 3_600_000;
/** A browser gets a new key this often. The one before works for requests already on their way. */
const CHANGE_AFTER = 10 * 60_000;
const OLD_KEY_MS = 2 * 60_000;
/** This many wrong tries in the hour before a sign-in make it worth a look. */
export const MANY_WRONG = 3;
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
  from: Wherefrom,
  what: 'Sign-in' | 'Setting up an authenticator',
  message: string,
  accept: (user: Known, now: Date) => Promise<string | null>,
): Promise<Known> {
  // One message for every failure, including a locked account.
  const refuse = async (reason: string, user?: Known): Promise<never> => {
    await audit({
      actor: input.email,
      actorRole: user?.role,
      actorId: user?.id,
      action: `${what} failed: ${reason}`,
      target: 'admin console',
      ...from,
      outcome: 'failed',
    });
    if (what === 'Sign-in')
      await AdminSignIn.create({ adminUserId: user?.id, email: input.email, ok: false, reason, ...from });
    throw new ApiError(401, 'SIGN_IN_FAILED', message);
  };

  const known = await withSecrets(input.email);
  if (!known?.active) {
    await verify(await (decoy ??= hashPassword(newToken())), input.password);
    return refuse(known ? `account ${known.status}` : 'unknown account', known ?? undefined);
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
  if (!taken) return refuse('locked', known);

  const wrong = (await verify(known.passwordHash, input.password))
    ? await accept(known, now)
    : 'wrong password';
  if (wrong) {
    if (taken.failedAttempts >= MAX_FAILURES)
      await AdminUser.updateOne(
        { id: known.id },
        { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
      );
    return refuse(wrong, known);
  }
  return known;
}

/** The first time only: a new key for the authenticator app, for whoever has the password they were given.
 *  Each look replaces the key, so one that somebody else saw stops working. */
export async function adminSetUp(deps: Deps, input: Login, from: Wherefrom) {
  const key = newTotpSecret();
  const user = await attempt(
    input,
    from,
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
    actorId: user.id,
    action: 'Was shown a new authenticator key',
    target: 'admin console',
    ...from,
    outcome: 'ok',
  });
  return { key, url: keyUrl(user.email, key) };
}
export const keyUrl = (email: string, key: string) =>
  `otpauth://totp/KIOSK%20Admin:${encodeURIComponent(email)}?secret=${key}&issuer=KIOSK%20Admin`;

export async function adminSignIn(
  deps: Deps,
  input: Login & { code?: string | undefined },
  from: Wherefrom,
): Promise<{ token: string; expiresAt: Date; user: AdminUserDoc }> {
  const user = await attempt(
    input,
    from,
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

  const { ip } = from;
  const before = { actor: user.email, action: { $in: ['Signed in', NEW_PLACE] }, outcome: 'ok' as const };
  const usual =
    !ip || (await AuditLog.exists({ ...before, ip })) || !(await AuditLog.exists(before))
      ? 'Signed in'
      : NEW_PLACE;
  const last = await AdminSignIn.findOne({ adminUserId: user.id, ok: true }).sort({ at: -1 });
  const since = new Date(Math.max(Date.now() - 3_600_000, last?.at.getTime() ?? 0));
  const wrong = await AdminSignIn.count({ adminUserId: user.id, ok: false, at: { $gt: since } });
  const odd =
    [usual === NEW_PLACE && 'New address', wrong >= MANY_WRONG && `After ${wrong} wrong tries`]
      .filter(Boolean)
      .join('. ') || undefined;
  const token = newToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  const session = await AdminSession.create({
    tokenHash: deps.vault.hash('admin-session', token),
    adminUserId: user.id,
    expiresAt,
    seenAt: now,
    changedAt: now,
    ...from,
  });
  await AdminUser.updateOne({ id: user.id }, { $set: { lastSignInAt: now } });
  await AdminSignIn.create({ adminUserId: user.id, email: user.email, ok: true, odd, ...from });
  await audit({
    actor: user.email,
    actorRole: user.role,
    actorId: user.id,
    sessionId: session.id,
    action: usual,
    target: 'admin console',
    ...from,
    outcome: 'ok',
  });
  if (odd && deps.mail)
    deps.background(
      deps.mail.send(
        user.email,
        'New sign-in to KIOSK Admin',
        `Hello ${user.name},

Someone signed in to KIOSK Admin as you: ${odd.toLowerCase()}.
Time: ${now.toUTCString()}
Address: ${ip ?? 'not known'}

If it was you, there is nothing to do. If not, tell a super admin now, so they can sign you out everywhere.
`,
      ),
      'Sign-in notice',
    );
  return { token, expiresAt, user };
}

/**
 * The sign-in a key belongs to. A key that was replaced and turns up later has been copied by someone, or the browser
 * never got its new one. Either way that sign-in ends.
 */
export async function adminSession(vault: Vault, token: string, from: Wherefrom) {
  const tokenHash = vault.hash('admin-session', token);
  const now = new Date();
  const session = await AdminSession.findOne({
    $or: [{ tokenHash }, { previousHash: tokenHash }],
    expiresAt: { $gt: now },
  });
  if (!session) return null;
  if (session.tokenHash !== tokenHash && !(session.previousUntil && session.previousUntil > now)) {
    await AdminSession.deleteOne({ id: session.id });
    const user = await AdminUser.findById(session.adminUserId);
    await audit({
      actor: user?.email ?? 'someone',
      actorRole: user?.role,
      actorId: user?.id,
      sessionId: session.id,
      action: 'Signed out: a key that had been replaced was used again',
      target: 'admin console',
      ...from,
      outcome: 'failed',
    });
    return null;
  }
  if (!session.seenAt || now.getTime() - session.seenAt.getTime() > 60_000)
    await AdminSession.updateOne({ id: session.id }, { $set: { seenAt: now } });
  return session;
}

/** A new key for the same sign-in. It still ends 8 hours after it began. */
export async function changeKey(vault: Vault, token: string, from: Wherefrom) {
  const session = await adminSession(vault, token, from);
  if (!session) throw unauthenticated();
  const tokenHash = vault.hash('admin-session', token);
  const now = new Date();
  if (
    session.tokenHash !== tokenHash ||
    now.getTime() - (session.changedAt ?? session.createdAt).getTime() < CHANGE_AFTER
  )
    return { token: null, expiresAt: null };
  const next = newToken();
  // Two requests at once: one of them changes it, and the other carries on with the old key for a moment.
  const done = await AdminSession.updateOne(
    { id: session.id, tokenHash },
    {
      $set: {
        tokenHash: vault.hash('admin-session', next),
        previousHash: tokenHash,
        previousUntil: new Date(now.getTime() + OLD_KEY_MS),
        changedAt: now,
      },
    },
  );
  return done.matchedCount
    ? { token: next, expiresAt: session.expiresAt.toISOString() }
    : { token: null, expiresAt: null };
}
