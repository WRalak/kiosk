import type { Deps } from '../app';
import { transaction, type Tx } from '../db';
import { ApiError } from '../http/errors';
import type { Wherefrom } from '../middleware/auth';
import { AdminInvitation, AdminReset, AdminSession, AdminUser, type AdminUserDoc } from '../models/admin';
import { freshLogin, hashPassword, keyUrl } from './admin-auth';
import { audit } from './audit';
import { matchTotp, newToken, newTotpSecret } from './crypto';
import { liveRole, roleNames } from './permissions';
import { consume } from './rate-limit';

/** How long someone has to accept an invitation, and to use a password link. */
const INVITE_MS = 72 * 3_600_000;
const RESET_MS = 24 * 3_600_000;
const FORGOT_MS = 3_600_000;
const hours = (ms: number) => `${ms / 3_600_000} ${ms === 3_600_000 ? 'hour' : 'hours'}`;

/** 256 random bits. Only the hash is stored, so nobody who reads the database can use a link. */
export const newLink = (deps: Deps, ms: number) => {
  const token = newToken();
  return { token, tokenHash: deps.vault.hash('admin-link', token), expiresAt: new Date(Date.now() + ms) };
};
export const inviteLink = (deps: Deps) => newLink(deps, INVITE_MS);
export const resetLink = (deps: Deps) => newLink(deps, RESET_MS);

type Page = 'join' | 'reset';
/** What follows # stays in the browser, so a link is never in a server's log. */
const address = (deps: Deps, page: Page, token: string) =>
  `${deps.env.ADMIN_URL!.replace(/\/$/, '')}/${page}#${token}`;

/** Sends a link by email. Without a mail service, or when it refuses, the caller has to pass the link on. */
export async function sendLink(
  deps: Deps,
  page: Page,
  to: { name: string; email: string },
  { token, expiresAt }: { token: string; expiresAt: Date },
  about: string,
) {
  let problem: string | null = null;
  if (deps.mail)
    try {
      await deps.mail.send(
        to.email,
        page === 'join' ? 'You’re invited to KIOSK Admin' : 'Choose a new KIOSK Admin password',
        `Hello ${to.name},

${about}

${address(deps, page, token)}

The link works once, until ${expiresAt.toUTCString()}. Never share it. If you didn’t expect this, you can ignore it.
`,
      );
      return { emailed: true, link: null, problem };
    } catch (err) {
      deps.logger.error({ err }, 'An email to staff could not be sent');
      problem = 'The email could not be sent, so pass the link on yourself.';
    }
  return { emailed: false, link: { page, token }, problem };
}

const gone = () =>
  new ApiError(
    410,
    'LINK_OVER',
    'This link has been used, replaced or cancelled, or it ran out. Ask for a new one.',
  );

const openInvitation = async (deps: Deps, token: string, session?: Tx) => {
  const invitation = await AdminInvitation.findOne(
    { tokenHash: deps.vault.hash('admin-link', token), status: 'pending', expiresAt: { $gt: new Date() } },
    { session },
  );
  if (!invitation) throw gone();
  return invitation;
};
export async function invitationOf(deps: Deps, token: string) {
  const invitation = await openInvitation(deps, token);
  const by = await AdminUser.findById(invitation.invitedBy);
  return {
    name: invitation.name,
    email: invitation.email,
    roleName: (await roleNames())(invitation.role),
    invitedBy: by?.name ?? 'KIOSK',
    expiresAt: invitation.expiresAt.toISOString(),
  };
}

/** Makes the account. Its role, email and countries come from the invitation and never from the browser. */
export async function join(deps: Deps, input: { token: string; password: string }, from: Wherefrom) {
  await openInvitation(deps, input.token);
  const { stored } = await freshLogin(deps.vault, input.password);
  const key = newTotpSecret();
  const email = await transaction(async (session) => {
    const invitation = await openInvitation(deps, input.token, session);
    const inviter = await AdminUser.findById(invitation.invitedBy, { session });
    const mine = {
      ...stored,
      totpSecret: deps.vault.encrypt(key),
      name: invitation.name,
      phone: invitation.phone ?? undefined,
      role: (await liveRole(invitation.role)).key,
      countries: invitation.countries,
      invitedBy: invitation.invitedBy,
      active: true,
      status: 'active' as const,
      statusAt: new Date(),
    };
    // Someone who left and came back keeps their history.
    const before = await AdminUser.findOne({ email: invitation.email }, { session });
    if (before && before.status !== 'deleted') throw gone();
    const shown = invitation.shownTo;
    const user = before
      ? await AdminUser.findOneAndUpdate(
          { id: before.id, status: 'deleted' },
          {
            $set: { ...mine, ...(shown && { madeBy: shown }) },
            $unset: { lockedUntil: 1, statusNote: 1, ...(!shown && { madeBy: 1 }) },
          },
          { session },
        ).orFail()
      : await AdminUser.create({ ...mine, email: invitation.email, madeBy: shown }, { session });
    const done = await AdminInvitation.updateOne(
      { id: invitation.id, status: 'pending' },
      { $set: { status: 'accepted', acceptedAt: new Date(), adminUserId: user.id } },
      { session },
    );
    if (!done.matchedCount) throw gone();
    await audit(
      {
        actor: user.email,
        actorRole: user.role,
        actorId: user.id,
        action: 'Accepted an invitation',
        target: `from ${inviter?.email ?? 'someone'}`,
        ...from,
        outcome: 'ok',
        subject: ['staff', user.id],
        after: { role: user.role, countries: user.countries },
      },
      session,
    );
    return user.email;
  });
  return { email, key, url: keyUrl(email, key) };
}

/** Always the same answer and about the same time, so it doesn't tell a stranger who works here. */
export async function forgot(deps: Deps, email: string, from: Wherefrom): Promise<void> {
  await consume(`admin-forgot:${email}`, 3, 3600);
  const user = await AdminUser.findOne({ email });
  const { mail } = deps;
  await audit({
    actor: email,
    actorRole: user?.role,
    actorId: user?.id,
    action: 'Asked for a new password',
    target: 'admin console',
    ...from,
    outcome: user?.active && mail ? 'ok' : 'failed',
  });
  // Someone who never set up an authenticator has only the password to prove who they are, so a colleague helps them.
  if (!user?.active || !mail || user.lastTotpStep === 0) return;
  const link = newLink(deps, FORGOT_MS);
  deps.background(
    AdminReset.create({ adminUserId: user.id, tokenHash: link.tokenHash, expiresAt: link.expiresAt }).then(
      () =>
        mail.send(
          user.email,
          'Choose a new KIOSK Admin password',
          `Hello ${user.name},

Someone asked for a new password for your KIOSK Admin account. If it was you, open this within ${hours(FORGOT_MS)}
and have your authenticator ready:

${address(deps, 'reset', link.token)}

If it wasn’t, do nothing. Your password hasn’t changed.
`,
        ),
    ),
    'Password email',
  );
}

const openReset = async (deps: Deps, token: string, session?: Tx) => {
  const found = await AdminReset.findOne(
    {
      tokenHash: deps.vault.hash('admin-link', token),
      usedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    },
    { session },
  );
  const user = found && (await AdminUser.findById(found.adminUserId, { session }).select('+totpSecret'));
  if (!found || !user?.active) throw gone();
  return { found, user };
};
/** A new key to scan is only for a link a colleague made for that, or someone who never had one. */
const scans = (found: { authenticator: boolean }, user: AdminUserDoc) =>
  found.authenticator || user.lastTotpStep === 0;
const skips = ({ env }: Deps) => env.ADMIN_SKIP_CODE && env.KIOSK_ENV === 'development';

export async function resetOf(deps: Deps, token: string) {
  const { found, user } = await openReset(deps, token);
  const authenticator = scans(found, user);
  return { email: user.email, authenticator, code: !authenticator && !skips(deps) };
}

export async function reset(
  deps: Deps,
  input: { token: string; password: string; code?: string | undefined },
  from: Wherefrom,
) {
  const first = await openReset(deps, input.token);
  await consume(`admin-reset:${first.found.id}`, 5, 900);
  const { stored } = await freshLogin(deps.vault, input.password);
  const key = scans(first.found, first.user) ? newTotpSecret() : null;
  const email = await transaction(async (session) => {
    const { found, user } = await openReset(deps, input.token, session);
    let sure: object;
    if (key) sure = { totpSecret: deps.vault.encrypt(key), lastTotpStep: 0, setUpUntil: stored.setUpUntil };
    else if (skips(deps)) sure = {};
    else {
      const step = input.code
        ? matchTotp(deps.vault.decrypt(user.totpSecret), input.code, user.lastTotpStep)
        : null;
      if (step === null)
        throw new ApiError(400, 'WRONG_CODE', 'That isn’t the code your authenticator shows now.', {
          fields: { code: ['Type the 6 digits it shows now'] },
        });
      sure = { lastTotpStep: step };
    }
    const shown = found.shownTo;
    await AdminUser.updateOne(
      { id: user.id },
      {
        $set: {
          passwordHash: stored.passwordHash,
          failedAttempts: 0,
          ...sure,
          ...(shown && { madeBy: shown }),
        },
        // Nobody else saw this link, so from now on the account is theirs alone.
        $unset: { lockedUntil: 1, ...(!shown && { madeBy: 1 }) },
      },
      { session },
    );
    await AdminReset.updateMany(
      { adminUserId: user.id, usedAt: { $exists: false } },
      { $set: { usedAt: new Date() } },
      { session },
    );
    await AdminSession.deleteMany({ adminUserId: user.id }, { session });
    await audit(
      {
        actor: user.email,
        actorRole: user.role,
        actorId: user.id,
        action: `Chose a new password with a link${key ? ', and a new authenticator' : ''}`,
        target: 'admin console',
        ...from,
        outcome: 'ok',
        subject: ['staff', user.id],
      },
      session,
    );
    return user.email;
  });
  if (deps.mail)
    deps.background(
      deps.mail.send(
        email,
        'Your KIOSK Admin password was changed',
        `Your KIOSK Admin password was changed just now, and every other sign-in was ended.

If it wasn’t you, tell a super admin now.
`,
      ),
      'Password notice',
    );
  return { email, key, url: key && keyUrl(email, key) };
}

/** Stops the password and every sign-in now, so nothing works until they choose a new one with the link. */
export async function stopSignIn(userId: string, session: Tx): Promise<void> {
  await AdminUser.updateOne(
    { id: userId },
    { $set: { passwordHash: await hashPassword(newToken()), failedAttempts: 0 }, $unset: { lockedUntil: 1 } },
    { session },
  );
  await AdminSession.deleteMany({ adminUserId: userId }, { session });
  await AdminReset.updateMany(
    { adminUserId: userId, usedAt: { $exists: false } },
    { $set: { usedAt: new Date() } },
    { session },
  );
}

/** Locks every super admin's row, so two of them can't close each other's account at the same moment. */
export async function keepOneOwner(session: Tx, change: () => Promise<unknown>): Promise<void> {
  const owners = () => AdminUser.find({ role: 'super_admin', active: true }, { session });
  await owners().forUpdate();
  await change();
  if (!(await owners()).length)
    throw new ApiError(409, 'LAST_SUPER_ADMIN', 'KIOSK always needs one super admin who can sign in.');
}
