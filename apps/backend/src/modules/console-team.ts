import { randomBytes } from 'node:crypto';
import {
  ADMIN_STATUSES,
  COUNTRY_CODES,
  CUSTOM_ROLE,
  DASHBOARD_OF,
  HOME_COUNTRY,
  isBuiltIn,
  type AdminPower,
  type AdminStatus,
} from '@kiosk/shared-types';
import {
  adminInvitations,
  adminPermissions,
  adminSessionList,
  adminSignInList,
  adminStaff,
  adminStaffMember,
  adminTeam,
  doneResponse,
  inviteMade,
  linkMade,
  newLogin,
  newRoleBody,
  newStaffBody,
  objectId,
  okResponse,
  pageQuery,
  reasonBody,
  renameRoleBody,
  roleAccessBody,
  roleChoices,
  roleKey,
  roleMade,
  signInQuery,
  staffDetailsBody,
  staffQuery,
  staffResetBody,
  staffRoleBody,
  staffStatusBody,
  type STAFF_SORTS,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import type { DocOf } from '../database/model';
import { isDuplicate, type Tx } from '../db';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards, whoDid } from '../middleware/auth';
import * as t from '../models';
import {
  AdminInvitation,
  AdminReset,
  AdminRoleRow,
  AdminSession,
  AdminSignIn,
  AdminUser,
  Approval,
  AuditLog,
  RoleAccess,
  type AdminUserDoc,
} from '../models/admin';
import { freshLogin } from '../services/admin-auth';
import { inviteLink, keepOneOwner, resetLink, sendLink, stopSignIn } from '../services/admin-links';
import { audit } from '../services/audit';
import { configAt } from '../services/config';
import { deviceName } from '../services/device-name';
import {
  accessOf,
  checkAccess,
  isWithin,
  liveRole,
  mostOf,
  roleNames,
  setAccess,
  type Access,
} from '../services/permissions';
import { act, agreedId, like, may, needPower, PAGE, paging, phoneLike, twoPeople } from './console';

const DAY = 86_400_000;
type Invitation = DocOf<typeof AdminInvitation>;
const stateOf = (i: Invitation) =>
  i.status === 'pending' && i.expiresAt <= new Date() ? ('expired' as const) : i.status;
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const activity = (r: DocOf<typeof AuditLog>) => ({
  id: r.id,
  at: r.at.toISOString(),
  actor: r.actor,
  action: r.action,
  target: r.target,
  outcome: r.outcome,
  reason: r.reason ?? null,
});

/**
 * The administration team: accounts, invitations, roles, sign-ins and sessions.
 *
 * Three rules hold for every change here, whoever asks and whatever their role says. Nobody changes their own account.
 * Only a super admin touches a super admin. And nobody hands out, or takes over, more than they have themselves.
 */
export function consoleTeamRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const common = { tag: 'Admin: team', security: 'admin' } as const;
  // Each change here has a power of its own, so opening the page is all the section gives.
  const team = { ...common, use: requireSection('admins', 'view') } as const;
  const roles = { ...common, use: requireSection('roles', 'view') } as const;
  const id = z.object({ id: objectId });

  // ---- The three rules ----
  const isOwner = (req: Request) => adminOf(req).user.role === 'super_admin';
  /** Whether this role holds nothing the person asking lacks. */
  const covers = async (req: Request, role: string) =>
    isOwner(req) || (role !== 'super_admin' && isWithin(await accessOf(role), adminOf(req).access));
  const refuse = async (req: Request, what: string, who: string, message: string): Promise<never> => {
    await audit({
      ...whoDid(req),
      action: `Tried to ${what}`,
      target: who,
      outcome: 'denied',
    });
    throw forbidden(message);
  };
  const mustCover = async (req: Request, role: string, who: string) => {
    if (await covers(req, role)) return;
    await refuse(
      req,
      'use a role with more than their own',
      who,
      role === 'super_admin'
        ? 'Only a super admin can do that.'
        : 'That role can do things yours can’t, so you can’t give it or change someone who has it.',
    );
  };
  const target = async (req: Request, power: AdminPower, userId: string): Promise<AdminUserDoc> => {
    await needPower(req, power);
    const user = await AdminUser.findById(userId);
    if (!user || user.status === 'deleted') throw notFound('Administrator not found.');
    if (user.id === adminOf(req).user.id)
      throw new ApiError(409, 'NOT_YOURSELF', 'Someone else has to change your account.');
    await mustCover(req, user.role, user.email);
    return user;
  };
  const twoNeeded = async () => (await configAt('approvals')).staff;
  const taken = (err: unknown): never => {
    if (isDuplicate(err)) throw new ApiError(409, 'EMAIL_TAKEN', 'Someone already has that email.');
    throw err;
  };

  // ---- Reading ----
  const signedInNow = async () =>
    AdminSession.totals<{ id: string; n: number }>(
      { id: sql`${t.adminSessions.adminUserId}`, n: sql`count(*)` },
      { expiresAt: { $gt: new Date() } },
      sql`group by 1`,
    );
  const shown = async (req: Request, users: AdminUserDoc[]) => {
    const me = adminOf(req).user.id;
    const [named, live, inviters, ok] = await Promise.all([
      roleNames(),
      signedInNow(),
      AdminUser.find({ id: { $in: users.flatMap((u) => u.invitedBy ?? []) } }),
      Promise.all(
        [...new Set(users.map((u) => u.role))].map(async (r) => [r, await covers(req, r)] as const),
      ).then((all) => new Map(all)),
    ]);
    const now = new Date();
    return users.map((u) => {
      const free = u.id !== me && u.status !== 'deleted' && ok.get(u.role) === true;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone ?? null,
        role: u.role,
        roleName: named(u.role),
        status: u.status,
        authenticator: u.lastTotpStep > 0,
        lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil.toISOString() : null,
        signedIn: live.some((s) => s.id === u.id),
        lastSignIn: iso(u.lastSignInAt),
        createdAt: u.createdAt.toISOString(),
        invitedBy: inviters.find((i) => i.id === u.invitedBy)?.name ?? null,
        countries: u.role === 'super_admin' ? [...COUNTRY_CODES] : u.countries,
        you: u.id === me,
        may: {
          update: free && may(req, 'admins_update'),
          suspend: free && may(req, 'admins_suspend'),
          delete: free && may(req, 'admins_delete'),
          countries: free && may(req, 'staff') && u.role !== 'super_admin',
        },
      };
    });
  };
  const signIns = async (found: DocOf<typeof AdminSignIn>[]) => {
    const people = await AdminUser.find({ id: { $in: found.flatMap((s) => s.adminUserId ?? []) } });
    return found.map((s) => ({
      id: s.id,
      at: s.at.toISOString(),
      email: s.email,
      person: s.adminUserId ?? null,
      name: people.find((p) => p.id === s.adminUserId)?.name ?? null,
      ok: s.ok,
      reason: s.reason ?? null,
      ip: s.ip ?? null,
      device: s.agent ? deviceName(s.agent) : null,
      odd: s.odd ?? null,
    }));
  };
  const session = (req: Request, s: DocOf<typeof AdminSession>) => ({
    id: s.id,
    since: s.createdAt.toISOString(),
    until: s.expiresAt.toISOString(),
    seen: iso(s.seenAt),
    ip: s.ip ?? null,
    device: s.agent ? deviceName(s.agent) : null,
    current: s.id === adminOf(req).sessionId,
  });

  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/team',
    summary: 'The administration team at a glance: how many, who is signed in, what stands out',
    response: adminTeam,
    handler: async () => {
      const now = new Date();
      const [byStatus, byRole, live, invitations, waiting, failedToday, locked, odd, recent, named] =
        await Promise.all([
          AdminUser.totals<{ status: AdminStatus; n: number }>(
            { status: sql`${t.adminUsers.status}`, n: sql`count(*)` },
            {},
            sql`group by 1`,
          ),
          AdminUser.totals<{ role: string; n: number }>(
            { role: sql`${t.adminUsers.role}`, n: sql`count(*)` },
            { active: true },
            sql`group by 1 order by 2 desc`,
          ),
          signedInNow(),
          AdminInvitation.count({ status: 'pending', expiresAt: { $gt: now } }),
          Approval.count({
            status: 'waiting',
            expiresAt: { $gt: now },
            kind: { $in: ['staff_role', 'staff_invite', 'staff_delete', 'role_access'] },
          }),
          AdminSignIn.count({ ok: false, at: { $gte: new Date(now.getTime() - DAY) } }),
          AdminUser.find({ lockedUntil: { $gt: now }, active: true }),
          AdminSignIn.find({ odd: { $exists: true }, at: { $gte: new Date(now.getTime() - 7 * DAY) } })
            .sort({ at: -1 })
            .limit(8),
          AuditLog.find({ subjectKind: { $in: ['staff', 'role'] } })
            .sort({ at: -1, id: -1 })
            .limit(12),
          roleNames(),
        ]);
      const count = (status: AdminStatus) => byStatus.find((s) => s.status === status)?.n ?? 0;
      return {
        total: count('active') + count('suspended') + count('deactivated'),
        active: count('active'),
        suspended: count('suspended'),
        deactivated: count('deactivated'),
        invitations,
        signedIn: live.length,
        waiting,
        failedToday,
        locked: locked.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: named(u.role),
          until: u.lockedUntil!.toISOString(),
        })),
        odd: await signIns(odd),
        roles: byRole.map((r) => ({ role: r.role, name: named(r.role), people: r.n })),
        recent: recent.map(activity),
        email: Boolean(deps.mail),
      };
    },
  });

  const sorted = (by: (typeof STAFF_SORTS)[number], way: 1 | -1) =>
    ({
      name: { name: way, id: 1 as const },
      role: { role: way, name: 1 as const },
      status: { status: way, name: 1 as const },
      last: { lastSignInAt: way, id: 1 as const },
      created: { createdAt: way, id: 1 as const },
    })[by];
  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/staff',
    summary: 'Administrators, with search, filters and sorting. Deleted ones only when asked for.',
    query: staffQuery,
    response: adminStaff,
    handler: async ({ query }, req) => {
      const match = {
        status: query.status ?? { $in: ADMIN_STATUSES.filter((s) => s !== 'deleted') },
        ...(query.role && { role: query.role }),
        ...(query.q && {
          $or: [{ name: like(query.q) }, { email: like(query.q) }, { phone: phoneLike(query.q) }],
        }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        AdminUser.find(match)
          .sort(sorted(query.sort, query.dir === 'desc' ? -1 : 1))
          .skip(skip)
          .limit(limit),
        AdminUser.count(match),
      ]);
      return { rows: await shown(req, found), total, page: query.page, pageSize: PAGE };
    },
  });
  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/staff/:id',
    summary: 'One administrator: what they may do, their sessions, sign-ins and history',
    params: id,
    response: adminStaffMember,
    handler: async ({ params }, req) => {
      const user = await AdminUser.findById(params.id);
      if (!user) throw notFound('Administrator not found.');
      const [[row], access, sessions, tries, did, done, waiting] = await Promise.all([
        shown(req, [user]),
        accessOf(user.role),
        AdminSession.find({ adminUserId: user.id, expiresAt: { $gt: new Date() } }).sort({ seenAt: -1 }),
        AdminSignIn.find({ $or: [{ adminUserId: user.id }, { email: user.email }] })
          .sort({ at: -1, id: -1 })
          .limit(15),
        AuditLog.find({ $or: [{ actorId: user.id }, { actor: user.email }] })
          .sort({ at: -1, id: -1 })
          .limit(20),
        AuditLog.find({ subjectKind: 'staff', subjectId: { $in: [user.id, user.email] } })
          .sort({ at: -1, id: -1 })
          .limit(20),
        Approval.find({
          subjectKind: 'staff',
          subjectId: user.id,
          status: 'waiting',
          expiresAt: { $gt: new Date() },
        }),
      ]);
      return {
        ...row!,
        statusNote: user.statusNote ?? null,
        statusAt: iso(user.statusAt),
        sections: [...access.sections],
        manage: [...access.manage],
        powers: [...access.powers],
        sessions: sessions.map((s) => session(req, s)),
        signIns: await signIns(tries),
        activity: did.map(activity),
        changes: done.map(activity),
        waiting: waiting.map((w) => ({ id: w.id, title: w.title })),
      };
    },
  });
  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/sessions',
    summary: 'Everyone signed in to the console now, and from where',
    query: pageQuery,
    response: adminSessionList,
    handler: async ({ query }, req) => {
      const people = query.q
        ? await AdminUser.find({ $or: [{ name: like(query.q) }, { email: like(query.q) }] }).distinct('id')
        : null;
      const match = {
        expiresAt: { $gt: new Date() },
        ...(people && { adminUserId: { $in: people } }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        AdminSession.find(match).sort({ seenAt: -1, id: -1 }).skip(skip).limit(limit),
        AdminSession.count(match),
      ]);
      const users = await AdminUser.find({ id: { $in: found.map((s) => s.adminUserId) } });
      const rows = await shown(req, users);
      return {
        rows: found.map((s) => {
          const p = rows.find((u) => u.id === s.adminUserId)!;
          return {
            ...session(req, s),
            person: { id: p.id, name: p.name, email: p.email, role: p.roleName },
            may: p.may.suspend,
          };
        }),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/sign-ins',
    summary: 'Every sign-in and refused try. Entries can’t be edited or deleted.',
    query: signInQuery,
    response: adminSignInList,
    handler: async ({ query }) => {
      const people = query.q ? await AdminUser.find({ name: like(query.q) }).distinct('id') : [];
      const match = {
        ...(query.view === 'ok' && { ok: true }),
        ...(query.view === 'failed' && { ok: false }),
        ...(query.view === 'odd' && { odd: { $exists: true } }),
        ...(query.person && { adminUserId: query.person }),
        ...(query.q && {
          $or: [
            { email: like(query.q) },
            { ip: like(query.q) },
            { reason: like(query.q) },
            { adminUserId: { $in: people } },
          ],
        }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        AdminSignIn.find(match).sort({ at: -1, id: -1 }).skip(skip).limit(limit),
        AdminSignIn.count(match),
      ]);
      return { rows: await signIns(found), total, page: query.page, pageSize: PAGE };
    },
  });

  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/team/roles',
    summary: 'Every role, and which of them you may give to someone',
    response: roleChoices,
    handler: async (_input, req) => {
      const all = await AdminRoleRow.find({ retiredAt: { $exists: false } }).sort({ builtIn: -1, id: 1 });
      return {
        roles: await Promise.all(
          all.map(async ({ key: role, name, note }) => ({ role, name, note, may: await covers(req, role) })),
        ),
      };
    },
  });

  // ---- Joining ----
  const free = async (email: string) => {
    if (await AdminUser.exists({ email, status: { $ne: 'deleted' } }))
      throw new ApiError(409, 'EMAIL_TAKEN', 'Someone already has that email.');
    if (await AdminInvitation.exists({ email, status: 'pending', expiresAt: { $gt: new Date() } }))
      throw new ApiError(409, 'ALREADY_INVITED', 'They already have an invitation. Send it again instead.');
  };
  const countriesOf = (req: Request, wanted: (typeof COUNTRY_CODES)[number][] | undefined) => {
    const { user } = adminOf(req);
    const list = [...new Set(wanted ?? [HOME_COUNTRY])];
    if (!isOwner(req) && !list.every((c) => user.countries.includes(c)))
      throw new ApiError(400, 'NOT_YOUR_COUNTRY', 'Choose only countries you work in yourself.');
    return list;
  };
  const inviting = newStaffBody.extend({ phone: z.string().optional(), by: objectId });
  /** Sends the link, or notes that this person was shown it. */
  const deliver = async (req: Request, invitation: Invitation, link: ReturnType<typeof inviteLink>) => {
    const { user } = adminOf(req);
    const sent = await sendLink(
      deps,
      'join',
      invitation,
      link,
      `${user.name} has invited you to join KIOSK Admin as ${(await roleNames())(invitation.role)}. Choose your password here:`,
    );
    // Whoever carries out someone else's request doesn't get the link: the one who asked makes a new one.
    const hidden = !sent.emailed && Boolean(agreedId(req));
    if (!sent.emailed && !hidden)
      await AdminInvitation.updateOne({ id: invitation.id }, { $set: { shownTo: user.id } });
    return {
      ok: true as const,
      email: invitation.email,
      ...sent,
      ...(hidden && { link: null }),
      expiresAt: link.expiresAt.toISOString(),
    };
  };
  const invite = async (req: Request, { by, ...body }: z.output<typeof inviting>) => {
    await free(body.email);
    await liveRole(body.role);
    const link = inviteLink(deps);
    const made = await act(
      req,
      'Invited an administrator',
      body.email,
      async (session) => {
        // One that ran out makes room for this one.
        await AdminInvitation.updateMany(
          { email: body.email, status: 'pending' },
          { $set: { status: 'revoked' } },
          { session },
        );
        return AdminInvitation.create(
          {
            ...body,
            countries: body.countries ?? [HOME_COUNTRY],
            tokenHash: link.tokenHash,
            expiresAt: link.expiresAt,
            invitedBy: by,
            sentAt: new Date(),
          },
          { session },
        );
      },
      { subject: ['staff', body.email], after: { role: body.role, countries: body.countries } },
    );
    return deliver(req, made, link);
  };
  const askInvite = twoPeople(deps, 'staff_invite', inviting, invite);
  /** One super admin alone may bring in the second. Otherwise nobody could ever agree to it. */
  const alone = async () => (await AdminUser.count({ role: 'super_admin', active: true })) < 2;
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/invitations',
    summary:
      'Invite an administrator. The link works once, for 72 hours. Another super admin has to agree to a new super admin.',
    status: 201,
    body: newStaffBody,
    response: inviteMade,
    handler: async ({ body }, req) => {
      await needPower(req, 'admins_create');
      await mustCover(req, body.role, body.email);
      const role = await liveRole(body.role);
      await free(body.email);
      const input = { ...body, countries: countriesOf(req, body.countries), by: adminOf(req).user.id };
      if (role.key !== 'super_admin' || !(await twoNeeded()) || (await alone())) return invite(req, input);
      const { waiting } = await askInvite(req, true, input, {
        title: `New ${role.name}: ${body.name}`,
        detail: body.email,
        subject: ['staff', body.email],
        reason: 'A super admin can do everything, so two people agree to each one.',
      });
      return { ok: true as const, waiting: waiting! };
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff',
    summary: 'Make an account at once. Its first password is shown once and works for 24 hours.',
    status: 201,
    body: newStaffBody,
    response: newLogin,
    handler: async ({ body }, req) => {
      await needPower(req, 'admins_create');
      await mustCover(req, body.role, body.email);
      const role = await liveRole(body.role);
      await free(body.email);
      if (role.key === 'super_admin' && (await twoNeeded()) && !(await alone()))
        throw new ApiError(409, 'TWO_STEPS', 'Invite them instead. Another super admin has to agree to it.');
      if (await AdminUser.exists({ email: body.email }))
        throw new ApiError(
          409,
          'WORKED_HERE',
          'They had an account before. Invite them, and they keep its history.',
        );
      const countries = countriesOf(req, body.countries);
      const { stored, password } = await freshLogin(deps.vault);
      const me = adminOf(req).user.id;
      await act(
        req,
        'Created an administrator',
        body.email,
        (session) =>
          AdminUser.create({ ...body, ...stored, countries, madeBy: me, invitedBy: me }, { session }),
        { subject: ['staff', body.email], after: { role: body.role, countries } },
      ).catch(taken);
      return { email: body.email, password };
    },
  });
  api.route({
    ...team,
    method: 'get',
    path: '/v1/admin/invitations',
    summary: 'Invitations: waiting, run out, accepted and cancelled',
    query: pageQuery,
    response: adminInvitations,
    handler: async ({ query }, req) => {
      const now = new Date();
      const match = {
        ...(query.view === 'pending' && { status: 'pending' as const, expiresAt: { $gt: now } }),
        ...(query.view === 'expired' && { status: 'pending' as const, expiresAt: { $lte: now } }),
        ...(query.view === 'accepted' && { status: 'accepted' as const }),
        ...(query.view === 'revoked' && { status: 'revoked' as const }),
        ...(query.q && { $or: [{ name: like(query.q) }, { email: like(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total, named] = await Promise.all([
        AdminInvitation.find(match).sort({ createdAt: -1, id: -1 }).skip(skip).limit(limit),
        AdminInvitation.count(match),
        roleNames(),
      ]);
      const by = await AdminUser.find({ id: { $in: found.map((i) => i.invitedBy) } });
      return {
        rows: await Promise.all(
          found.map(async (i) => ({
            id: i.id,
            name: i.name,
            email: i.email,
            role: i.role,
            roleName: named(i.role),
            status: stateOf(i),
            invitedBy: by.find((u) => u.id === i.invitedBy)?.name ?? 'Someone',
            createdAt: i.createdAt.toISOString(),
            sentAt: i.sentAt.toISOString(),
            sent: i.sent,
            expiresAt: i.expiresAt.toISOString(),
            person: i.adminUserId ?? null,
            may: i.status === 'pending' && may(req, 'admins_create') && (await covers(req, i.role)),
          })),
        ),
        total,
        page: query.page,
        pageSize: PAGE,
        email: Boolean(deps.mail),
      };
    },
  });
  const pending = async (req: Request, invitationId: string) => {
    await needPower(req, 'admins_create');
    const invitation = await AdminInvitation.findById(invitationId);
    if (!invitation) throw notFound('Invitation not found.');
    await mustCover(req, invitation.role, invitation.email);
    if (invitation.status !== 'pending')
      throw new ApiError(409, 'NOT_PENDING', 'This invitation has been accepted or cancelled.');
    return invitation;
  };
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/invitations/:id/resend',
    summary: 'A new link for the same invitation. The one before stops working.',
    params: id,
    response: linkMade,
    handler: async ({ params }, req) => {
      const invitation = await pending(req, params.id);
      await liveRole(invitation.role);
      const link = inviteLink(deps);
      await act(
        req,
        'Sent an invitation again',
        invitation.email,
        async (session) => {
          const done = await AdminInvitation.updateOne(
            { id: invitation.id, status: 'pending' },
            {
              $set: { tokenHash: link.tokenHash, expiresAt: link.expiresAt, sentAt: new Date() },
              $inc: { sent: 1 },
              $unset: { shownTo: 1 },
            },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'NOT_PENDING', 'This invitation is over.');
        },
        { subject: ['staff', invitation.email] },
      );
      return deliver(req, invitation, link);
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/invitations/:id/revoke',
    summary: 'Cancel an invitation. Its link stops working now.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const invitation = await pending(req, params.id);
      await act(
        req,
        'Cancelled an invitation',
        invitation.email,
        async (session) => {
          const done = await AdminInvitation.updateOne(
            { id: invitation.id, status: 'pending' },
            { $set: { status: 'revoked' } },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'NOT_PENDING', 'This invitation is over.');
        },
        { subject: ['staff', invitation.email], reason: body.reason },
      );
      return { ok: true as const };
    },
  });

  // ---- Changing an account ----
  api.route({
    ...team,
    method: 'patch',
    path: '/v1/admin/staff/:id',
    summary: 'Correct someone’s name, email or phone. A new email signs them out.',
    params: id,
    body: staffDetailsBody,
    response: okResponse,
    handler: async ({ params, body: { reason, phone, ...body } }, req) => {
      const user = await target(req, 'admins_update', params.id);
      const moved = body.email !== user.email;
      if (moved) await free(body.email);
      await act(
        req,
        'Edited an administrator',
        user.email,
        async (session) => {
          await AdminUser.updateOne(
            { id: user.id },
            {
              $set: {
                ...body,
                ...(phone && { phone }),
                // Links for the account now go where this person chose, so the two count as one for approvals.
                ...(moved && { madeBy: adminOf(req).user.id }),
              },
              ...(!phone && { $unset: { phone: 1 } }),
            },
            { session },
          );
          if (moved) await AdminSession.deleteMany({ adminUserId: user.id }, { session });
        },
        {
          subject: ['staff', user.id],
          reason,
          before: { name: user.name, email: user.email, phone: user.phone ?? null },
          after: { ...body, phone },
        },
      ).catch(taken);
      return { ok: true as const };
    },
  });

  /** Changes a role or a status, ends every sign-in, and never leaves KIOSK without a super admin. */
  const change = async (
    req: Request,
    user: AdminUserDoc,
    next: { role?: string; status?: AdminStatus },
    action: string,
    reason: string,
    more?: (session: Tx) => Promise<unknown>,
  ) => {
    const status = next.status ?? user.status;
    const role = next.role ?? user.role;
    await act(
      req,
      action,
      user.email,
      (session) =>
        keepOneOwner(session, async () => {
          await AdminUser.updateOne(
            { id: user.id },
            {
              $set: {
                role,
                status,
                active: status === 'active',
                ...(status !== user.status && { statusAt: new Date(), statusNote: reason }),
              },
            },
            { session },
          );
          await AdminSession.deleteMany({ adminUserId: user.id }, { session });
          // Whoever is stopped can't come back through a link sent before.
          if (status !== 'active')
            await AdminReset.updateMany(
              { adminUserId: user.id, usedAt: { $exists: false } },
              { $set: { usedAt: new Date() } },
              { session },
            );
          await more?.(session);
        }),
      {
        subject: ['staff', user.id],
        reason,
        before: { role: user.role, status: user.status },
        after: { role, status },
      },
    );
  };
  const existing = async (userId: string) => {
    const user = await AdminUser.findById(userId);
    if (!user || user.status === 'deleted') throw notFound('Administrator not found.');
    return user;
  };
  const setRole = twoPeople(
    deps,
    'staff_role',
    z.object({
      id: objectId,
      body: z.object({ role: roleKey, active: z.boolean(), reason: z.string() }),
    }),
    async (req, { id: userId, body }) => {
      const user = await existing(userId);
      if (user.id === adminOf(req).user.id)
        throw new ApiError(409, 'NOT_YOURSELF', 'Someone else has to change your account.');
      const role = await liveRole(body.role);
      const back = body.active && user.status !== 'active';
      await change(
        req,
        user,
        { role: role.key, ...(back && { status: 'active' as const }) },
        role.key !== user.role ? `Set role to ${role.name}` : 'Restored an administrator',
        body.reason,
      );
    },
  );
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff/:id/role',
    summary: 'Give someone another role. It needs a second person, and signs them out.',
    params: id,
    body: staffRoleBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      const user = await target(req, 'admins_update', params.id);
      await mustCover(req, body.role, user.email);
      const role = await liveRole(body.role);
      if (role.key === user.role) throw new ApiError(409, 'NO_CHANGE', 'That is their role already.');
      const named = await roleNames();
      return setRole(
        req,
        await twoNeeded(),
        { id: user.id, body: { role: role.key, active: user.active, reason: body.reason } },
        {
          title: `${user.name}: ${named(user.role)} → ${role.name}`,
          detail: user.email,
          subject: ['staff', user.id],
          reason: body.reason,
        },
      );
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff/:id/status',
    summary: 'Suspend or deactivate someone, at once. Letting them back in needs a second person.',
    params: id,
    body: staffStatusBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      const user = await target(req, 'admins_suspend', params.id);
      if (user.status === body.status)
        throw new ApiError(409, 'NO_CHANGE', `This account is ${body.status} already.`);
      if (body.status !== 'active') {
        await change(
          req,
          user,
          { status: body.status },
          body.status === 'suspended' ? 'Suspended an administrator' : 'Deactivated an administrator',
          body.reason,
        );
        return { ok: true as const };
      }
      return setRole(
        req,
        await twoNeeded(),
        { id: user.id, body: { role: user.role, active: true, reason: body.reason } },
        {
          title: `Let ${user.name} back in`,
          detail: `${user.email}, ${user.status} now`,
          subject: ['staff', user.id],
          reason: body.reason,
        },
      );
    },
  });
  const erase = twoPeople(
    deps,
    'staff_delete',
    z.object({ id: objectId, reason: z.string() }),
    async (req, input) => {
      const user = await existing(input.id);
      if (user.id === adminOf(req).user.id)
        throw new ApiError(409, 'NOT_YOURSELF', 'Someone else has to change your account.');
      // The name and email stay, because the audit log is no use without them. Nothing that could sign in does.
      const { stored } = await freshLogin(deps.vault);
      await change(req, user, { status: 'deleted' }, 'Deleted an administrator', input.reason, (session) =>
        AdminUser.updateOne(
          { id: user.id },
          {
            $set: { passwordHash: stored.passwordHash, totpSecret: stored.totpSecret, lastTotpStep: 0 },
            $unset: { phone: 1, setUpUntil: 1, lockedUntil: 1 },
          },
          { session },
        ),
      );
    },
  );
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff/:id/delete',
    summary: 'Close an account for good. It needs a second person. What they did stays in the audit log.',
    params: id,
    body: reasonBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      const user = await target(req, 'admins_delete', params.id);
      return erase(
        req,
        await twoNeeded(),
        { id: user.id, reason: body.reason },
        {
          title: `Delete ${user.name}`,
          detail: `${user.email}. They can’t be let back in, only invited again.`,
          subject: ['staff', user.id],
          reason: body.reason,
        },
      );
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff/:id/sign-out',
    summary: 'Sign someone out of the console everywhere',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const user = await target(req, 'admins_suspend', params.id);
      await act(
        req,
        'Signed an administrator out everywhere',
        user.email,
        (session) => AdminSession.deleteMany({ adminUserId: user.id }, { session }),
        { subject: ['staff', user.id], reason: body.reason },
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/sessions/:id/end',
    summary: 'End one sign-in. Its key can’t be used again.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'admins_suspend');
      const found = await AdminSession.findById(params.id);
      if (!found) throw notFound('That sign-in is already over.');
      if (found.id === adminOf(req).sessionId)
        throw new ApiError(409, 'THIS_ONE', 'This is the sign-in you are using. Sign out instead.');
      const user = await AdminUser.findById(found.adminUserId).orFail();
      // Your own other browsers are yours to end.
      if (user.id !== adminOf(req).user.id) await mustCover(req, user.role, user.email);
      await act(
        req,
        'Ended one sign-in',
        user.email,
        (session) => AdminSession.deleteOne({ id: found.id }, { session }),
        {
          subject: ['staff', user.id],
          reason: body.reason,
          before: { ip: found.ip, device: found.agent && deviceName(found.agent) },
        },
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...team,
    method: 'post',
    path: '/v1/admin/staff/:id/reset',
    summary:
      'Require a new password. The old one stops now, and they get a link that works once for 24 hours.',
    params: id,
    body: staffResetBody,
    response: linkMade,
    handler: async ({ params, body }, req) => {
      const user = await target(req, 'admins_update', params.id);
      if (user.status !== 'active')
        throw new ApiError(409, 'NOT_ACTIVE', 'Restore the account first, then reset its password.');
      const me = adminOf(req).user;
      const link = resetLink(deps);
      const made = await act(
        req,
        body.authenticator ? 'Reset a password and authenticator' : 'Required a new password',
        user.email,
        async (session) => {
          await stopSignIn(user.id, session);
          return AdminReset.create(
            {
              adminUserId: user.id,
              tokenHash: link.tokenHash,
              expiresAt: link.expiresAt,
              authenticator: body.authenticator,
              askedBy: me.id,
            },
            { session },
          );
        },
        { subject: ['staff', user.id], reason: body.reason },
      );
      const sent = await sendLink(
        deps,
        'reset',
        user,
        link,
        `${me.name} asked you to choose a new password for KIOSK Admin. Your old one no longer works. Choose the new one here:`,
      );
      if (!sent.emailed) await AdminReset.updateOne({ id: made.id }, { $set: { shownTo: me.id } });
      return { ok: true as const, email: user.email, ...sent, expiresAt: link.expiresAt.toISOString() };
    },
  });

  // ---- Roles and what they may do ----
  const accessIn = (
    role: string,
    body: {
      sections: Access['sections'];
      manage?: Access['manage'] | undefined;
      powers: Access['powers'];
      without?: Access['without'] | undefined;
    },
    now: Access['without'] = [],
  ): Access => ({
    sections: body.sections,
    manage: body.manage ?? mostOf(role).manage.filter((s) => body.sections.includes(s)),
    powers: body.powers,
    without: body.without ?? now,
  });
  api.route({
    ...roles,
    method: 'get',
    path: '/v1/admin/permissions',
    summary: 'Every role, and what each may open, change and do',
    response: adminPermissions,
    handler: async () => {
      const [all, people, waiting] = await Promise.all([
        AdminRoleRow.find({ retiredAt: { $exists: false } }).sort({ builtIn: -1, id: 1 }),
        AdminUser.totals<{ role: string; n: number }>(
          { role: sql`${t.adminUsers.role}`, n: sql`count(*)` },
          { status: { $ne: 'deleted' } },
          sql`group by 1`,
        ),
        Approval.find({ kind: 'role_access', status: 'waiting', expiresAt: { $gt: new Date() } }),
      ]);
      return {
        roles: await Promise.all(
          all.map(async ({ key: role, name, note, builtIn, dashboard }) => {
            const [access, last] = await Promise.all([
              accessOf(role),
              RoleAccess.findOne({ role }).sort({ at: -1, id: -1 }),
            ]);
            const most = mostOf(role);
            return {
              role,
              name,
              note,
              builtIn,
              dashboard: isBuiltIn(role) ? DASHBOARD_OF[role] : dashboard,
              without: [...access.without],
              sections: [...access.sections],
              manage: [...access.manage],
              powers: [...access.powers],
              mostSections: [...most.sections],
              mostManage: [...most.manage],
              mostPowers: [...most.powers],
              people: people.find((p) => p.role === role)?.n ?? 0,
              changed:
                last && role !== 'super_admin'
                  ? { by: last.by, at: last.at.toISOString(), reason: last.reason }
                  : null,
              waiting: waiting.some((w) => w.subjectId === role),
            };
          }),
        ),
      };
    },
  });
  const changeAccess = twoPeople(
    deps,
    'role_access',
    z.object({ role: roleKey, body: roleAccessBody }),
    async (req, { role, body }) => {
      const { name } = await liveRole(role);
      const before = await accessOf(role);
      const after = accessIn(role, body, before.without);
      await act(
        req,
        `Changed what ${name} can do`,
        role,
        (session) => setAccess(role, after, adminOf(req).user.email, body.reason, session),
        { subject: ['role', role], reason: body.reason, before, after },
      );
    },
  );
  api.route({
    ...roles,
    method: 'put',
    path: '/v1/admin/permissions/:role',
    summary: 'Change what a role may open, change and do, for everyone who has it. It needs a second person.',
    params: z.object({ role: roleKey }),
    body: roleAccessBody,
    response: doneResponse,
    handler: async ({ params: { role }, body }, req) => {
      await needPower(req, 'staff');
      const { name } = await liveRole(role);
      const now = await accessOf(role);
      const wants = accessIn(role, body, now.without);
      checkAccess(role, wants);
      const diff = (kind: keyof Access, label: string) => {
        const [had, next]: [readonly string[], readonly string[]] = [now[kind], wants[kind]];
        return [
          ...next.filter((x) => !had.includes(x)).map((x) => `+ ${label}${x}`),
          ...had.filter((x) => !next.includes(x)).map((x) => `− ${label}${x}`),
        ];
      };
      const changes = [
        ...diff('sections', 'open '),
        ...diff('manage', 'change '),
        ...diff('powers', ''),
        ...diff('without', 'never '),
      ];
      if (!changes.length) throw new ApiError(409, 'NO_CHANGE', 'That is what this role can do already.');
      return changeAccess(
        req,
        await twoNeeded(),
        { role, body },
        {
          title: `Permissions of ${name}`,
          detail: changes.join('\n'),
          subject: ['role', role],
          reason: body.reason,
        },
      );
    },
  });
  const nameTaken = (err: unknown): never => {
    if (isDuplicate(err)) throw new ApiError(409, 'NAME_TAKEN', 'There is already a role with that name.');
    throw err;
  };
  api.route({
    ...roles,
    method: 'post',
    path: '/v1/admin/roles',
    summary: 'Make a role. Nobody has it until someone is given it.',
    status: 201,
    body: newRoleBody,
    response: roleMade,
    handler: async ({ body }, req) => {
      await needPower(req, 'staff');
      const words = body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 40);
      // The end keeps a name that is used again from getting the history of the role before it.
      const role = `${CUSTOM_ROLE}${words}_${randomBytes(2).toString('hex')}`;
      const access = accessIn(role, body);
      checkAccess(role, access);
      const by = adminOf(req).user.email;
      await act(
        req,
        `Made the role ${body.name}`,
        role,
        async (session) => {
          await AdminRoleRow.create(
            { key: role, name: body.name, note: body.note, dashboard: body.dashboard, by },
            { session },
          );
          await setAccess(role, access, by, body.reason, session);
        },
        { subject: ['role', role], reason: body.reason, after: access },
      ).catch(nameTaken);
      return { ok: true as const, role };
    },
  });
  const own = async (req: Request, key: string) => {
    await needPower(req, 'staff');
    const role = await liveRole(key);
    if (role.builtIn)
      throw new ApiError(
        409,
        'BUILT_IN',
        'This role comes with KIOSK. Change what it may do, or make your own.',
      );
    return role;
  };
  api.route({
    ...roles,
    method: 'patch',
    path: '/v1/admin/roles/:role',
    summary: 'Rename a role you made',
    params: z.object({ role: roleKey }),
    body: renameRoleBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const role = await own(req, params.role);
      await act(
        req,
        `Renamed the role ${role.name}`,
        role.key,
        (session) => AdminRoleRow.updateOne({ id: role.id }, { $set: body }, { session }),
        {
          subject: ['role', role.key],
          before: { name: role.name, note: role.note, dashboard: role.dashboard },
          after: body,
        },
      ).catch(nameTaken);
      return { ok: true as const };
    },
  });
  api.route({
    ...roles,
    method: 'post',
    path: '/v1/admin/roles/:role/retire',
    summary: 'Take a role you made off the list, once nobody has it',
    params: z.object({ role: roleKey }),
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const role = await own(req, params.role);
      await act(
        req,
        `Retired the role ${role.name}`,
        role.key,
        async (session) => {
          const used =
            (await AdminUser.exists({ role: role.key, status: { $ne: 'deleted' } }, { session })) ||
            (await AdminInvitation.exists({ role: role.key, status: 'pending' }, { session }));
          if (used)
            throw new ApiError(
              409,
              'IN_USE',
              'Someone has this role or an invitation to it. Move them first.',
            );
          await AdminRoleRow.updateOne({ id: role.id }, { $set: { retiredAt: new Date() } }, { session });
        },
        { subject: ['role', role.key], reason: body.reason },
      );
      return { ok: true as const };
    },
  });
}
