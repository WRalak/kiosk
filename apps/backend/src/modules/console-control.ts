import {
  ADMIN_POWER_KEYS,
  ADMIN_ROLE_LABELS,
  ADMIN_ROLES,
  ADMIN_SECTIONS,
  OWNER_ONLY,
  ROLE_LIMITS,
  type AdminSection,
  type Subject,
} from '@kiosk/shared-types';
import { formatPhone } from '@kiosk/utilities';
import {
  adminActivity,
  adminHistory,
  historyQuery,
  adminAudit,
  adminPermissions,
  adminPrivacy,
  adminRequests,
  auditQuery,
  decideRequestBody,
  disclosureBody,
  doneResponse,
  madeResponse,
  objectId,
  okResponse,
  pageQuery,
  privacyActBody,
  privacyBody,
  reasonBody,
  reportFile,
  revealBody,
  revealResponse,
  roleAccessBody,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import * as t from '../models';
import { AdminUser, Approval, AuditLog, RoleAccess } from '../models/admin';
import { Consent, Disclosure, PrivacyRequest, Purge } from '../models/care';
import { Account } from '../models/identity';
import { Business, Rider, Staff } from '../models/marketplace';
import { configAt } from '../services/config';
import { closeAccount, dataOf, keptFor } from '../services/privacy';
import { PURGE_EVERY } from '../services/purge';
import { consume } from '../services/rate-limit';
import { accessOf, checkAccess, setAccess } from '../services/permissions';
import {
  act,
  agreedId,
  decideApproval,
  like,
  may,
  needPower,
  PAGE,
  paging,
  record,
  twoPeople,
  whyNot,
} from './console';

const DAY = 86_400_000;

/** Who may do what, who agreed to it, and who looked: approvals, permissions, private details, audit, privacy. */
export function consoleControlRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: control', security: 'admin' } as const;
  const id = z.object({ id: objectId });

  // ---- Two people ----
  const emails = async (ids: (string | undefined)[]) => {
    const people = await AdminUser.find({ id: { $in: ids.flatMap((i) => i ?? []) } });
    return (who: string | undefined) => people.find((p) => p.id === who)?.email ?? null;
  };
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'get',
    path: '/v1/admin/requests',
    summary: 'What people asked for that needs a second person, and what was decided',
    query: pageQuery,
    response: adminRequests,
    handler: async ({ query }, req) => {
      await Approval.updateMany(
        { status: 'waiting', expiresAt: { $lte: new Date() } },
        { $set: { status: 'expired' } },
      );
      const { user } = adminOf(req);
      const approves = may(req, 'approve');
      const mine = approves ? {} : { askedBy: user.id };
      const match = {
        ...mine,
        ...(query.view === 'waiting' && { status: 'waiting' as const }),
        ...(query.view === 'done' && { status: { $ne: 'waiting' as const } }),
        ...(query.q && { $or: [{ title: like(query.q) }, { reason: like(query.q) }] }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total, waiting] = await Promise.all([
        Approval.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Approval.count(match),
        Approval.count({ ...mine, status: 'waiting' }),
      ]);
      const email = await emails(found.flatMap((a) => [a.askedBy, a.decidedBy]));
      return {
        rows: found.map((a) => ({
          id: a.id,
          kind: a.kind,
          title: a.title,
          detail: a.detail,
          amount: a.amount ?? null,
          reason: a.reason,
          subject: a.subjectKind ? { kind: a.subjectKind, id: a.subjectId ?? '' } : null,
          askedBy: email(a.askedBy) ?? 'Someone',
          askedAt: a.createdAt.toISOString(),
          status: a.status,
          decidedBy: email(a.decidedBy),
          decidedAt: a.decidedAt?.toISOString() ?? null,
          note: a.note ?? null,
          cutOff:
            a.status === 'approved' && !a.doneAt && Date.now() - (a.decidedAt?.getTime() ?? 0) > 5 * 60_000,
          expiresAt: a.expiresAt.toISOString(),
          mine: a.askedBy === user.id,
          whyNot: whyNot(req, a),
        })),
        total,
        page: query.page,
        pageSize: PAGE,
        waiting,
      };
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/requests/:id',
    summary: 'Agree to someone else’s request, which carries it out, or refuse it',
    params: id,
    body: decideRequestBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await decideApproval(deps, req, params.id, body);
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/requests/:id/withdraw',
    summary: 'Take back your own request',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      const { user } = adminOf(req);
      await act(req, 'Took back a request', params.id, async (session) => {
        const done = await Approval.updateOne(
          { id: params.id, askedBy: user.id, status: 'waiting' },
          { $set: { status: 'withdrawn' } },
          { session },
        );
        if (!done.matchedCount) throw new ApiError(409, 'NOT_WAITING', 'This is no longer waiting.');
      });
      return { ok: true as const };
    },
  });

  // ---- Permissions ----
  const settings = { ...common, use: requireSection('settings') } as const;
  api.route({
    ...settings,
    method: 'get',
    path: '/v1/admin/permissions',
    summary: 'What each role may open and do',
    response: adminPermissions,
    handler: async () => {
      const people = await AdminUser.totals<{ role: string; n: number }>(
        { role: sql`${t.adminUsers.role}`, n: sql`count(*)` },
        { active: true },
        sql`group by 1`,
      );
      return {
        roles: await Promise.all(
          ADMIN_ROLES.map(async (role) => {
            const [access, last] = await Promise.all([
              accessOf(role),
              RoleAccess.findOne({ role }).sort({ at: -1, id: -1 }),
            ]);
            const most = ROLE_LIMITS[role];
            return {
              role,
              sections: [...access.sections],
              powers: [...access.powers],
              mostSections: [...(most ?? ADMIN_SECTIONS)],
              mostPowers:
                role === 'super_admin'
                  ? [...ADMIN_POWER_KEYS]
                  : most
                    ? []
                    : ADMIN_POWER_KEYS.filter((p) => !OWNER_ONLY.includes(p)),
              people: people.find((p) => p.role === role)?.n ?? 0,
              changed:
                last && role !== 'super_admin'
                  ? { by: last.by, at: last.at.toISOString(), reason: last.reason }
                  : null,
            };
          }),
        ),
      };
    },
  });
  const changeAccess = twoPeople(
    deps,
    'role_access',
    z.object({ role: z.enum(ADMIN_ROLES), body: roleAccessBody }),
    async (req, { role, body }) => {
      const before = await accessOf(role);
      await act(
        req,
        `Changed what ${ADMIN_ROLE_LABELS[role]} can do`,
        role,
        (session) => setAccess(role, body, adminOf(req).user.email, body.reason, session),
        {
          subject: ['role', role],
          reason: body.reason,
          before,
          after: { sections: body.sections, powers: body.powers },
        },
      );
    },
  );
  api.route({
    ...settings,
    method: 'put',
    path: '/v1/admin/permissions/:role',
    summary: 'Change what a role may open and do, for everyone who has it. It needs a second person.',
    params: z.object({ role: z.enum(ADMIN_ROLES) }),
    body: roleAccessBody,
    response: doneResponse,
    handler: async ({ params: { role }, body }, req) => {
      await needPower(req, 'staff');
      checkAccess(role, body);
      const now = await accessOf(role);
      const diff = (kind: 'sections' | 'powers') => {
        const [had, wants]: [readonly string[], readonly string[]] = [now[kind], body[kind]];
        return [
          ...wants.filter((x) => !had.includes(x)).map((x) => `+ ${x}`),
          ...had.filter((x) => !wants.includes(x)).map((x) => `− ${x}`),
        ];
      };
      const changes = [...diff('sections'), ...diff('powers')];
      if (!changes.length) throw new ApiError(409, 'NO_CHANGE', 'That is what this role can do already.');
      return changeAccess(
        req,
        (await configAt('approvals')).staff,
        { role, body },
        {
          title: `Permissions of ${ADMIN_ROLE_LABELS[role]}`,
          detail: changes.join('\n'),
          subject: ['role', role],
          reason: body.reason,
        },
      );
    },
  });

  // ---- Private details ----
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/reveal',
    summary: 'See someone’s private details in full, once, with a reason. Every time is recorded.',
    body: revealBody,
    response: revealResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'reveal');
      const open = adminOf(req).access.sections;
      const allowed = {
        customer: ['customers', 'orders'],
        business: ['businesses'],
        rider: ['riders', 'orders'],
      } as const;
      if (!allowed[body.kind].some((s) => open.includes(s)))
        throw forbidden('Your role can’t see this kind of record.');
      await consume(
        `reveal:${adminOf(req).user.id}`,
        60,
        3600,
        'That is a lot of private details for one hour.',
      );
      const fields = await detailsOf(body.kind, body.id);
      // Written before anything is shown, so there is no way to look without leaving a trace.
      await record(req, 'Saw private details', `${body.kind} ${body.id}`, undefined, {
        subject: [body.kind, body.id],
        reason: body.reason,
        after: { shown: fields.map((f) => f.label) },
        sensitive: true,
      });
      return { fields };
    },
  });

  // ---- One record's history, for whoever can open the record ----
  const SEEN_IN: Partial<Record<Subject, AdminSection[]>> = {
    customer: ['customers'],
    business: ['businesses'],
    rider: ['riders'],
    order: ['orders'],
    ticket: ['support', 'disputes'],
    case: ['safety'],
    payment: ['transactions'],
    payout: ['payouts'],
    refund: ['refunds'],
    product: ['products'],
    message: ['messaging'],
    config: ['settings'],
  };
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'get',
    path: '/v1/admin/history',
    summary: 'What staff did to one record, and why',
    query: historyQuery,
    response: adminHistory,
    handler: async ({ query }, req) => {
      const { sections } = adminOf(req).access;
      if (!['audit' as const, ...(SEEN_IN[query.kind] ?? [])].some((s) => sections.includes(s)))
        throw forbidden('Your role can’t see this kind of record.');
      const found = await AuditLog.find({ subjectKind: query.kind, subjectId: query.id })
        .sort({ at: -1 })
        .limit(50);
      return {
        rows: found.map((r) => ({
          at: r.at.toISOString(),
          actor: r.actor,
          action: r.action,
          outcome: r.outcome,
          reason: r.reason ?? null,
        })),
      };
    },
  });

  // ---- Audit ----
  const auditing = { ...common, use: requireSection('audit') } as const;
  api.route({
    ...auditing,
    method: 'get',
    path: '/v1/admin/audit',
    summary: 'Every staff action and refusal. Entries can’t be edited or deleted.',
    query: auditQuery,
    response: adminAudit,
    handler: async ({ query }) => {
      const match = {
        ...(['ok', 'denied', 'failed'].includes(query.view) && {
          outcome: query.view as 'ok' | 'denied' | 'failed',
        }),
        ...(query.view === 'private' && { sensitive: true }),
        ...(query.view === 'approved' && { approvalId: { $exists: true } }),
        ...(query.kind && { subjectKind: query.kind }),
        ...(query.id && { subjectId: query.id }),
        ...(query.actor && { actor: query.actor }),
        ...((query.from || query.to) && {
          at: { ...(query.from && { $gte: query.from }), ...(query.to && { $lt: query.to }) },
        }),
        ...(query.q && {
          $or: [
            { actor: like(query.q) },
            { action: like(query.q) },
            { target: like(query.q) },
            { reason: like(query.q) },
          ],
        }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        AuditLog.find(match).sort({ at: -1, id: -1 }).skip(skip).limit(limit),
        AuditLog.count(match),
      ]);
      return {
        rows: found.map((r) => ({
          id: r.id,
          at: r.at.toISOString(),
          actor: r.actor,
          role: r.actorRole ?? null,
          action: r.action,
          target: r.target,
          outcome: r.outcome,
          reason: r.reason ?? null,
          ip: r.ip ?? null,
          subject: r.subjectKind ? { kind: r.subjectKind, id: r.subjectId ?? '' } : null,
          before: r.before ?? null,
          after: r.after ?? null,
          approvalId: r.approvalId ?? null,
          sensitive: r.sensitive,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
  api.route({
    ...auditing,
    method: 'get',
    path: '/v1/admin/activity',
    summary: 'How much each member of staff did, was refused, and looked at, in 30 days',
    response: adminActivity,
    handler: async () => {
      const a = t.auditLogs;
      const found = await AuditLog.totals<{
        email: string;
        actions: number;
        refused: number;
        private: number;
        last: Date;
      }>(
        {
          email: sql`${a.actor}`,
          actions: sql`count(*) filter (where ${a.outcome} = 'ok')`,
          refused: sql`count(*) filter (where ${a.outcome} <> 'ok')`,
          private: sql`count(*) filter (where ${a.sensitive})`,
          last: sql`max(${a.at})`,
        },
        { at: { $gte: new Date(Date.now() - 30 * DAY) } },
        sql`group by 1 order by 2 desc limit 100`,
      );
      return { staff: found.map((f) => ({ ...f, last: new Date(f.last).toISOString() })) };
    },
  });

  // ---- Privacy ----
  const privacy = { ...common, use: requireSection('privacy') } as const;
  api.route({
    ...privacy,
    method: 'get',
    path: '/v1/admin/privacy',
    summary: 'People who asked for their data or for deletion, consent, and how long records are kept',
    query: pageQuery,
    response: adminPrivacy,
    handler: async ({ query }) => {
      const people = query.q
        ? await Account.find({ name: like(query.q) })
            .limit(200)
            .distinct('id')
        : [];
      const match = {
        ...(query.view === 'open' && { status: { $in: ['open', 'ready'] as ('open' | 'ready')[] } }),
        ...(query.q && { accountId: { $in: people } }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total, everyone, last, leaving, gone] = await Promise.all([
        PrivacyRequest.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        PrivacyRequest.count(match),
        Account.count({ deletion: { $exists: false } }),
        Consent.totals<{ given: boolean; n: number }>(
          { given: sql`${t.consents.given}`, n: sql`count(*)` },
          {
            kind: 'marketing',
            $sql: sql`not exists (select 1 from ${t.consents} later where later.account_id = ${t.consents.accountId} and later.kind = ${t.consents.kind} and (later.at, later.id) > (${t.consents.at}, ${t.consents.id}))
              and exists (select 1 from ${t.accounts} where ${t.accounts.id} = ${t.consents.accountId} and ${Account.where({ deletion: { $exists: false } })})`,
          },
          sql`group by 1`,
        ),
        Account.count({ deletion: { $exists: true }, 'deletion.purgedAt': { $exists: false } }),
        Account.count({ 'deletion.purgedAt': { $exists: true } }),
      ]);
      const [purges, papers] = await Promise.all([
        Purge.find({}).sort({ at: -1 }).limit(10),
        Disclosure.find({}).sort({ at: -1 }).limit(50),
      ]);
      const agreedTo = await Approval.find({ id: { $in: papers.map((p) => p.approvalId) } });
      const seconds = await AdminUser.find({ id: { $in: agreedTo.flatMap((a) => a.decidedBy ?? []) } });
      const [names, waiting] = await Promise.all([
        Account.find({ id: { $in: found.map((r) => r.accountId) } }).select('name'),
        Approval.find({ status: 'waiting', kind: { $in: ['deletion', 'data_export'] } }),
      ]);
      const yes = last.find((l) => l.given)?.n ?? 0;
      const no = last.find((l) => !l.given)?.n ?? 0;
      return {
        rows: found.map((r) => ({
          id: r.id,
          kind: r.kind,
          accountId: r.accountId,
          name: names.find((n) => n.id === r.accountId)?.name || 'Deleted account',
          received: r.received,
          status: r.status,
          openedBy: r.openedBy,
          note: r.note ?? null,
          at: r.createdAt.toISOString(),
          dueAt: r.dueAt.toISOString(),
          readyUntil: r.readyUntil?.toISOString() ?? null,
          doneAt: r.doneAt?.toISOString() ?? null,
          waiting: waiting.some((w) => w.subjectId === r.id),
        })),
        total,
        page: query.page,
        pageSize: PAGE,
        consent: { yes, no, never: Math.max(0, everyone - yes - no) },
        kept: keptFor(),
        deleted: { waiting: leaving, finished: gone },
        purges: {
          last: purges.map((p) => ({ at: p.at.toISOString(), accounts: p.accounts, expired: p.expired })),
          next: purges[0] ? new Date(purges[0].at.getTime() + PURGE_EVERY).toISOString() : null,
        },
        disclosures: papers.map((p) => ({
          id: p.id,
          at: p.at.toISOString(),
          receivedOn: p.receivedOn.toISOString(),
          askedBy: p.askedBy,
          authority: p.authority,
          accountId: p.accountId ?? null,
          disclosed: p.disclosed,
          told: p.told,
          toldNote: p.toldNote,
          by: p.by,
          approvedBy:
            seconds.find((s) => s.id === agreedTo.find((a) => a.id === p.approvalId)?.decidedBy)?.email ?? '',
        })),
      };
    },
  });
  api.route({
    ...privacy,
    method: 'post',
    path: '/v1/admin/privacy',
    summary: 'Record that someone asked for their data, or to be deleted',
    status: 201,
    body: privacyBody,
    response: madeResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'privacy');
      if (!(await Account.exists({ id: body.accountId, deletion: { $exists: false } })))
        throw notFound('Customer not found.');
      if (
        await PrivacyRequest.exists({
          accountId: body.accountId,
          kind: body.kind,
          status: { $in: ['open', 'ready'] },
        })
      )
        throw new ApiError(409, 'ALREADY_OPEN', 'They already have a request like this.');
      const made = await act(
        req,
        `Recorded a request for ${body.kind === 'export' ? 'someone’s data' : 'deletion'}`,
        body.accountId,
        (session) =>
          PrivacyRequest.create(
            { ...body, openedBy: adminOf(req).user.email, dueAt: new Date(Date.now() + 30 * DAY) },
            { session },
          ),
        { subject: ['customer', body.accountId], reason: body.received },
      );
      return { ok: true as const, id: made.id };
    },
  });
  const disclose = twoPeople(
    deps,
    'disclosure',
    disclosureBody.extend({ by: z.string() }),
    async (req, x) => {
      const approvalId = agreedId(req);
      // Always asked for with a second person, so there is always one here.
      if (!approvalId) throw new Error('A disclosure without a second person');
      await act(
        req,
        `Agreed to give details to ${x.askedBy}`,
        x.authority,
        (session) => Disclosure.create({ ...x, receivedOn: new Date(x.receivedOn), approvalId }, { session }),
        {
          subject: x.accountId ? ['customer', x.accountId] : ['privacy', approvalId],
          reason: x.disclosed,
          sensitive: true,
        },
      );
    },
  );
  api.route({
    ...privacy,
    method: 'post',
    path: '/v1/admin/disclosures',
    summary:
      'Ask to give an authority someone’s details. It always needs a second person, and is kept for good.',
    body: disclosureBody,
    response: doneResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'privacy');
      if (body.accountId && !(await Account.exists({ id: body.accountId })))
        throw notFound('Customer not found.');
      return disclose(
        req,
        true,
        { ...body, by: adminOf(req).user.email },
        {
          title: `Give details to ${body.askedBy}`,
          detail: `On the grounds of: ${body.authority}\nWhat they get: ${body.disclosed}\nPerson told: ${body.told.replaceAll('_', ' ')}. ${body.toldNote}`,
          subject: ['privacy', body.accountId ?? body.authority.slice(0, 60)],
          reason: body.authority,
        },
      );
    },
  });
  const finish = async (requestId: string) => {
    const found = await PrivacyRequest.findOne({ id: requestId, status: 'open' });
    if (!found) throw new ApiError(409, 'NOT_OPEN', 'This request has already been dealt with.');
    return found;
  };
  const input = z.object({ id: objectId, reason: z.string() });
  const erase = twoPeople(deps, 'deletion', input, async (req, { id: requestId, reason }) => {
    const request = await finish(requestId);
    const account = await Account.findById(request.accountId).orFail();
    const purgeAfter = await closeAccount(deps, account);
    await act(
      req,
      'Deleted an account at its owner’s request',
      account.id,
      (session) =>
        PrivacyRequest.updateOne(
          { id: requestId },
          { $set: { status: 'done', doneAt: new Date(), note: reason } },
          { session },
        ),
      {
        subject: ['customer', account.id],
        reason,
        after: { removedBy: purgeAfter.toISOString() },
        sensitive: true,
      },
    );
  });
  const allowExport = twoPeople(deps, 'data_export', input, async (req, { id: requestId, reason }) => {
    const request = await finish(requestId);
    await act(
      req,
      'Allowed an export of someone’s data',
      request.accountId,
      (session) =>
        PrivacyRequest.updateOne(
          { id: requestId },
          { $set: { status: 'ready', readyUntil: new Date(Date.now() + 3 * DAY), note: reason } },
          { session },
        ),
      { subject: ['customer', request.accountId], reason, sensitive: true },
    );
  });
  api.route({
    ...privacy,
    method: 'post',
    path: '/v1/admin/privacy/:id',
    summary: 'Carry out a request, which always needs a second person, or refuse it',
    params: id,
    body: privacyActBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'privacy');
      const request = await finish(params.id);
      if (body.action === 'refuse') {
        await act(
          req,
          `Refused a request for ${request.kind === 'export' ? 'data' : 'deletion'}`,
          request.accountId,
          (session) =>
            PrivacyRequest.updateOne(
              { id: request.id },
              { $set: { status: 'refused', doneAt: new Date(), note: body.reason } },
              { session },
            ),
          { subject: ['customer', request.accountId], reason: body.reason },
        );
        return { ok: true as const };
      }
      return (request.kind === 'export' ? allowExport : erase)(
        req,
        true,
        { id: request.id, reason: body.reason },
        {
          title: request.kind === 'export' ? 'Export someone’s data' : 'Delete an account for good',
          detail: `Asked for: ${request.received}`,
          subject: ['privacy', request.id],
          reason: body.reason,
        },
      );
    },
  });
  api.route({
    ...privacy,
    method: 'post',
    path: '/v1/admin/privacy/:id/file',
    summary: 'The data itself, once a second person has agreed',
    params: id,
    body: reasonBody,
    response: reportFile,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'privacy');
      const request = await PrivacyRequest.findById(params.id);
      if (request?.status !== 'ready' || !request.readyUntil || request.readyUntil < new Date())
        throw new ApiError(409, 'NOT_READY', 'This isn’t approved, or its three days have passed.');
      const data = await dataOf(request.accountId);
      await record(req, 'Downloaded someone’s data', request.accountId, undefined, {
        subject: ['customer', request.accountId],
        reason: body.reason,
        sensitive: true,
      });
      return {
        filename: `kiosk-data-${request.id}.json`,
        contentType: 'application/json',
        base64: Buffer.from(JSON.stringify(data, null, 2)).toString('base64'),
      };
    },
  });
  api.route({
    ...privacy,
    method: 'post',
    path: '/v1/admin/privacy/:id/delivered',
    summary: 'Say that the person has their data',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'privacy');
      await act(
        req,
        'Gave someone their data',
        params.id,
        async (session) => {
          const done = await PrivacyRequest.updateOne(
            { id: params.id, status: 'ready' },
            { $set: { status: 'done', doneAt: new Date(), note: body.reason } },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'NOT_READY', 'This isn’t ready to hand over.');
        },
        { subject: ['privacy', params.id], reason: body.reason },
      );
      return { ok: true as const };
    },
  });
}

async function detailsOf(kind: z.infer<typeof revealBody>['kind'], recordId: string) {
  const phone = (p: string | undefined) => (p && !p.startsWith('deleted:') ? formatPhone(p) : 'Not given');
  const missing = () => notFound('Not found.');
  if (kind === 'business') {
    const business = await Business.findById(recordId).orFail(missing);
    const owner = await Staff.findOne({ businessId: business.id, staffRole: 'owner' });
    const person = owner && (await Account.findById(owner.accountId));
    return [
      { label: 'Owner', value: person?.name || 'No name' },
      { label: 'Owner’s phone', value: phone(person?.phone) },
      { label: 'Owner’s email', value: person?.email ?? 'Not given' },
      { label: business.tillKind === 'paybill' ? 'Paybill' : 'Till', value: business.till },
      { label: 'KRA PIN', value: business.kraPin },
    ];
  }
  const rider = kind === 'rider' ? await Rider.findById(recordId).orFail(missing) : null;
  const person = await Account.findById(rider?.accountId ?? recordId).orFail(missing);
  return [
    { label: 'Name', value: person.name || 'No name' },
    { label: 'Phone', value: phone(person.phone) },
    { label: 'Email', value: person.email ?? 'Not given' },
    ...(rider?.emergency?.phone
      ? [{ label: 'Emergency contact', value: `${rider.emergency.name}, ${phone(rider.emergency.phone)}` }]
      : []),
  ];
}
