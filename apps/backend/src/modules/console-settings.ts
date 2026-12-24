import { sql } from 'drizzle-orm';
import { type DocOf } from '../database/model';
import * as t from '../models';
import type { commissionRule } from '@kiosk/validation';
import { COUNTRY_CODES, CATEGORIES, CATEGORY_KEYS, type DocumentType } from '@kiosk/shared-types';
import {
  adminAudit,
  adminExpiring,
  adminHealth,
  adminSettings,
  adminStaff,
  adminTickets,
  commissionBody,
  CONFIG_KEYS,
  CONFIG_LABELS,
  configBody,
  inviteBody,
  newLogin,
  objectId,
  okResponse,
  pageQuery,
  passwordBody,
  planForBody,
  reminderBody,
  staffBody,
  ticketBody,
  ticketResponse,
} from '@kiosk/validation';
import { verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { newId } from '../db';
import type { Deps } from '../app';
import { serviceStates } from '../env';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import { AdminSession, AdminUser, AuditLog } from '../models/admin';
import { CommissionRule, ConfigVersion } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Fault, Incident } from '../models/ops';
import { Counter } from '../models/commerce';
import { Ticket } from '../models/payments';
import { hashPassword } from '../services/admin-auth';
import { addCommissionRule, configAt, pickRate, saveConfig } from '../services/config';
import { newTotpSecret } from '../services/crypto';
import { dayStart } from '../services/finance';
import { losingRows, marginNow } from '../services/margin';
import { choosePlan } from '../services/growth';
import { appWeek, BEATS, type Beat } from '../services/monitor';
import { notify } from '../services/notify';
import { consume } from '../services/rate-limit';
import { makeTicket } from '../services/tracking';
import { act, like, needPower, PAGE, paging, phoneLike, record } from './console';

type Rule = DocOf<typeof CommissionRule>;
type State = 'in_force' | 'scheduled' | 'past';

/** Whether a rate applies today, compared with the other rates for the same business or category. */
const stateOf = (r: Rule, all: Rule[]): State => {
  const now = new Date();
  if (r.effectiveFrom > now) return 'scheduled';
  if (r.effectiveTo && r.effectiveTo <= now) return 'past';
  const newer = all.some(
    (o) =>
      o !== r &&
      String(o.businessId) === String(r.businessId) &&
      o.category === r.category &&
      o.kind === r.kind &&
      o.effectiveFrom <= now &&
      (!o.effectiveTo || o.effectiveTo > now) &&
      (o.effectiveFrom > r.effectiveFrom ||
        (+o.effectiveFrom === +r.effectiveFrom && String(o.id) > String(r.id))),
  );
  return newer ? 'past' : 'in_force';
};
export const toRule = (r: Rule, who: string, all: Rule[]): z.input<typeof commissionRule> => ({
  id: String(r.id),
  who,
  pct: r.pct,
  kind: r.kind,
  effectiveFrom: r.effectiveFrom.toISOString(),
  effectiveTo: r.effectiveTo?.toISOString() ?? null,
  note: r.note ?? null,
  by: r.by,
  state: stateOf(r, all),
});

export function consoleSettingsRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: trust and settings', security: 'admin' } as const;
  const id = z.object({ id: objectId });

  // ---- Support and disputes: the same tickets, split by kind ----
  for (const section of ['support', 'disputes'] as const) {
    const kind = section === 'support' ? 'support' : 'dispute';
    const tickets = { ...common, use: requireSection(section) } as const;
    api.route({
      method: 'get',
      tag: 'Admin',
      security: 'admin',
      path: '/v1/admin/health',
      summary: 'What is broken now, what broke lately, and whether repeating work is running',
      use: requireSection('health'),
      response: adminHealth,
      handler: async () => {
        const now = Date.now();
        const [open, closed, beats, faults, apps] = await Promise.all([
          Incident.find({ open: true }).sort({ level: 1, openedAt: 1 }),
          Incident.find({ open: false }).sort({ closedAt: -1 }).limit(20),
          Counter.find({ id: /^beat:/ }),
          Fault.totals<{
            kind: (typeof adminHealth)['_output']['faults'][number]['kind'];
            message: string;
            count: number;
            lastAt: Date;
            requestId: string | null;
            version: string | null;
          }>(
            {
              kind: sql`${t.faults.kind}`,
              message: sql`${t.faults.message}`,
              count: sql`count(*)`,
              lastAt: sql`max(${t.faults.at})`,
              requestId: sql`(array_agg(${t.faults.requestId} order by ${t.faults.at} desc))[1]`,
              version: sql`(array_agg(${t.faults.version} order by ${t.faults.at} desc))[1]`,
            },
            { at: { $gte: new Date(now - 7 * 86_400_000) } },
            sql`group by 1, 2 order by 4 desc limit 50`,
          ),
          appWeek(new Date(now)),
        ]);
        return {
          version: deps.env.RELEASE ?? null,
          incidents: [...open, ...closed].map((i) => ({
            id: String(i.id),
            level: i.level,
            title: i.title,
            detail: i.detail,
            section: i.section,
            openedAt: i.openedAt.toISOString(),
            closedAt: i.closedAt?.toISOString() ?? null,
          })),
          work: Object.entries(BEATS).map(([key, { label, every }]) => {
            const last = beats.find((b) => b.id === `beat:${key as Beat}`)?.value;
            return {
              name: label,
              lastRun: last ? new Date(last).toISOString() : null,
              // Before its first run, it is late only once the API has been up long enough for one.
              late: now - (last ?? now - process.uptime() * 1000) > every * 3 + 5 * 60_000,
            };
          }),
          faults: faults.map((f) => ({
            kind: f.kind,
            message: f.message,
            count: f.count,
            lastAt: f.lastAt.toISOString(),
            requestId: f.requestId ?? null,
            version: f.version ?? null,
          })),
          apps,
          services: serviceStates(deps.env).map((s) => ({
            name: s.label,
            set: s.state === 'set',
            without: s.without,
          })),
          alerts: {
            webhook: Boolean(deps.env.ALERT_WEBHOOK_URL),
            phones: deps.env.ALERT_PHONES.length,
            heartbeat: Boolean(deps.env.HEARTBEAT_URL),
          },
        };
      },
    });

    api.route({
      ...tickets,
      method: 'get',
      path: `/v1/admin/${section}`,
      summary: section === 'support' ? 'Tickets from the app' : 'Cases where people disagree',
      query: pageQuery,
      response: adminTickets,
      handler: async ({ query }) => {
        const people = query.q
          ? await Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] })
              .limit(200)
              .distinct('id')
          : [];
        const match = {
          kind,
          ...(['open', 'resolved'].includes(query.view) && { status: query.view as 'open' | 'resolved' }),
          ...(query.q && { $or: [{ message: like(query.q) }, { accountId: { $in: people } }] }),
        } as const;
        const { skip, limit } = paging(query.page);
        const [rows, total, open, resolvedToday] = await Promise.all([
          Ticket.find(match)
            // Longest wait first among those still open.
            .sort(query.view === 'open' ? { createdAt: 1 } : { createdAt: -1 })
            .skip(skip)
            .limit(limit),
          Ticket.count(match),
          Ticket.count({ kind, status: 'open' }),
          Ticket.count({ kind, status: 'resolved', updatedAt: { $gte: dayStart() } }),
        ]);
        const [accounts, orders] = await Promise.all([
          Account.find({ id: { $in: rows.map((t) => t.accountId) } }),
          Order.find({ id: { $in: rows.flatMap((t) => t.orderId ?? []) } }).select('number'),
        ]);
        return {
          rows: rows.map((t) => {
            const from = accounts.find((a) => a.id === t.accountId);
            return {
              id: String(t.id),
              from: from?.name || 'Deleted account',
              phone: from && !from.deletion ? from.phone : '',
              role: t.role,
              message: t.message,
              order: orders.find((o) => t.orderId === o.id)?.number ?? null,
              orderId: t.orderId ? String(t.orderId) : null,
              owner: t.owner ?? null,
              reply: t.reply ?? null,
              status: t.status,
              outcome: t.outcome ?? null,
              at: t.createdAt.toISOString(),
            };
          }),
          total,
          page: query.page,
          pageSize: PAGE,
          open,
          resolvedToday,
        };
      },
    });
    api.route({
      ...tickets,
      method: 'post',
      path: `/v1/admin/${section}/:id`,
      summary: 'Take, answer, pass on or resolve a ticket',
      params: id,
      body: ticketBody,
      response: okResponse,
      handler: async ({ params, body }, req) => {
        const { user } = adminOf(req);
        const change = {
          take: { owner: user.name },
          reply: { owner: user.name, ...(body.action === 'reply' && { reply: body.text }) },
          dispute: { kind: 'dispute' as const },
          resolve: {
            status: 'resolved' as const,
            resolvedBy: user.email,
            ...(body.action === 'resolve' && { outcome: body.text }),
          },
        }[body.action];
        const label = {
          take: 'Took a ticket',
          reply: 'Replied to a ticket',
          dispute: 'Opened a dispute from a ticket',
          resolve: 'Resolved a ticket',
        }[body.action];
        const ticket = await act(req, label, params.id, async (session) => {
          const found = await Ticket.findOneAndUpdate(
            { id: params.id, kind, status: 'open' },
            { $set: change },
            { session },
          );
          if (!found) throw new ApiError(409, 'NOT_OPEN', 'This ticket is already closed.');
          return found;
        });
        if (body.action === 'reply' || body.action === 'resolve')
          deps.background(
            notify(
              deps,
              [ticket.accountId],
              { title: 'KIOSK support', body: body.text },
              { to: ticket.role, sms: true },
            ),
            'Ticket reply',
          );
        return { ok: true as const };
      },
    });
  }

  // ---- Compliance ----
  const compliance = { ...common, use: requireSection('compliance') } as const;
  api.route({
    ...compliance,
    method: 'get',
    path: '/v1/admin/audit',
    summary: 'Every staff action and refusal. Entries can’t be edited or deleted.',
    query: pageQuery,
    response: adminAudit,
    handler: async ({ query }) => {
      const match = {
        ...(['ok', 'denied', 'failed'].includes(query.view) && {
          outcome: query.view as 'ok' | 'denied' | 'failed',
        }),
        ...(query.q && {
          $or: [{ actor: like(query.q) }, { action: like(query.q) }, { target: like(query.q) }],
        }),
      };
      const { skip, limit } = paging(query.page);
      const [rows, total] = await Promise.all([
        AuditLog.find(match).sort({ at: -1, id: -1 }).skip(skip).limit(limit),
        AuditLog.count(match),
      ]);
      return {
        rows: rows.map((r) => ({
          id: String(r.id),
          at: r.at.toISOString(),
          actor: r.actor,
          role: r.actorRole ?? null,
          action: r.action,
          target: r.target,
          outcome: r.outcome,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
  api.route({
    ...compliance,
    method: 'get',
    path: '/v1/admin/expiring',
    summary: 'Documents that have run out or will in the next 60 days',
    response: adminExpiring,
    handler: async () => {
      const soon = new Date(Date.now() + 60 * 86_400_000);
      const match = {
        $sql: sql`jsonb_path_exists(documents, '$[*].expiresAt ? (@ < $soon)', jsonb_build_object('soon', ${soon.toISOString()}::text))`,
      };
      const [shops, riders] = await Promise.all([Business.find(match), Rider.find(match)]);
      const people = await Account.find({ id: { $in: riders.map((r) => r.accountId) } }).select('name');
      const rows = [
        ...shops.map((b) => ({ kind: 'business' as const, name: b.name, holder: b })),
        ...riders.map((r) => ({
          kind: 'rider' as const,
          name: people.find((p) => p.id === r.accountId)?.name ?? '',
          holder: r,
        })),
      ].flatMap(({ kind, name, holder }) =>
        holder.documents
          .filter((d) => d.expiresAt && d.expiresAt < soon)
          .map((d) => ({
            ownerId: String(holder.id),
            kind,
            name,
            type: d.type as DocumentType,
            expiresAt: d.expiresAt!.toISOString(),
          })),
      );
      return { documents: rows.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)) };
    },
  });
  api.route({
    ...compliance,
    method: 'post',
    path: '/v1/admin/expiring/remind',
    summary: 'Ask someone for a new document',
    body: reminderBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await consume(`remind:${body.ownerId}:${body.type}`, 1, 86_400, 'A reminder has already gone today.');
      const grant = await RoleGrant.findOne(
        body.kind === 'business'
          ? { businessId: body.ownerId, staffRole: 'owner' }
          : { riderId: body.ownerId },
      );
      if (!grant) throw notFound('Not found.');
      const what = body.type.replaceAll('_', ' ');
      await notify(
        deps,
        [grant.accountId],
        {
          title: 'A document is running out',
          body: `Your ${what} on KIOSK is about to run out. Contact support in the app to send a new one.`,
        },
        { to: body.kind, sms: true },
      );
      await record(req, `Asked for a new ${what}`, `${body.kind} ${body.ownerId}`);
      return { ok: true as const };
    },
  });

  // ---- Rates and rules ----
  const settings = { ...common, use: requireSection('settings') } as const;
  const readSettings = async (): Promise<z.input<typeof adminSettings>> => {
    const now = new Date();
    const [versions, rules] = await Promise.all([
      ConfigVersion.find().sort({ effectiveFrom: -1, id: -1 }),
      CommissionRule.find().sort({ effectiveFrom: -1, id: -1 }),
    ]);
    const shops = await Business.find({ id: { $in: rules.flatMap((r) => r.businessId ?? []) } }).select(
      'name',
    );
    const label = (key: string) => CATEGORIES.find((c) => c.key === key)!.label;
    const who = (r: Rule) =>
      r.businessId
        ? (shops.find((b) => b.id === r.businessId)?.name ?? 'A business')
        : r.category
          ? label(r.category)
          : 'Every category';
    return {
      configs: await Promise.all(
        CONFIG_KEYS.filter((key) => key !== 'catalog').map(async (key) => {
          const mine = versions.filter((v) => v.key === key);
          const current = mine.find((v) => v.effectiveFrom <= now);
          return {
            key,
            label: CONFIG_LABELS[key],
            value: await configAt(key, now),
            history: mine.slice(0, 20).map((v) => ({
              id: String(v.id),
              value: v.value as unknown,
              effectiveFrom: v.effectiveFrom.toISOString(),
              by: v.by,
              note: v.note ?? null,
              state: (v.effectiveFrom > now ? 'scheduled' : v === current ? 'in_force' : 'past') as State,
            })),
          };
        }),
      ),
      commission: {
        byCategory: CATEGORY_KEYS.map((category) => ({
          category,
          pct: pickRate(rules, { id: newId(), category }, now).pct,
        })),
        rules: rules.slice(0, 200).map((r) => toRule(r, who(r), rules)),
      },
      margins: await marginNow(),
    };
  };

  api.route({
    ...settings,
    method: 'get',
    path: '/v1/admin/settings',
    summary: 'Every rate in force, what is scheduled, and the history',
    response: adminSettings,
    handler: readSettings,
  });
  api.route({
    ...settings,
    method: 'put',
    path: '/v1/admin/settings/:key',
    summary: 'Change one group of rates from now or a later date. Placed orders keep their amounts.',
    params: z.object({ key: z.enum(CONFIG_KEYS).exclude(['catalog']) }),
    body: configBody,
    response: adminSettings,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'prices');
      const from = body.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
      const losing = await losingRows(params.key, body.value, from);
      if (losing.length && !body.acceptLoss)
        throw new ApiError(
          409,
          'NEGATIVE_MARGIN',
          `KIOSK would lose money on these deliveries: ${losing.join('; ')}. Confirm that you mean it, or change the prices.`,
        );
      await act(
        req,
        `Changed ${CONFIG_LABELS[params.key]}${body.note ? `: ${body.note}` : ''}`,
        `from ${from.toISOString()}${losing.length ? `, accepting a loss on: ${losing.join('; ')}` : ''}`,
        (session) => saveConfig(params.key, body.value, from, adminOf(req).user.email, body.note, session),
      );
      return readSettings();
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/commission',
    summary: 'Add a commission rate for everyone, a category or one business',
    status: 201,
    body: commissionBody,
    response: adminSettings,
    handler: async ({ body }, req) => {
      await needPower(req, 'prices');
      if (body.category && body.businessId)
        throw new ApiError(400, 'PICK_ONE', 'Choose a category or a business, not both.');
      const business = body.businessId ? await Business.findById(body.businessId) : null;
      if (body.businessId && !business) throw notFound('Business not found.');
      const from = body.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
      await act(
        req,
        `Set ${body.kind} commission to ${body.pct}% from ${from.toISOString()}`,
        business?.name ?? body.category ?? 'every category',
        (session) =>
          addCommissionRule(
            {
              ...body,
              effectiveFrom: from,
              effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : undefined,
            },
            adminOf(req).user.email,
            session,
          ),
      );
      return readSettings();
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/businesses/:id/plan',
    summary: 'Put a business on a plan, at an agreed price if there is one',
    params: id,
    body: planForBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'prices');
      const business = await Business.findById(params.id);
      if (!business) throw notFound('Business not found.');
      await choosePlan(business.id, body.plan, adminOf(req).user.email, body.price);
      await record(req, `Set the plan to ${body.plan}`, business.name);
      return { ok: true as const };
    },
  });

  // ---- Staff ----
  const staffList = async (me: string): Promise<z.input<typeof adminStaff>> => {
    const [users, seen] = await Promise.all([
      AdminUser.find().sort({ active: -1, name: 1 }),
      AuditLog.totals<{ id: string; at: Date }>(
        { id: sql`${t.auditLogs.actor}`, at: sql`max(${t.auditLogs.at})` },
        { outcome: 'ok' },
        sql`group by 1`,
      ),
    ]);
    return {
      staff: users.map((u) => ({
        id: String(u.id),
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.active,
        lastActive: seen.find((s) => s.id === u.email)?.at.toISOString() ?? null,
        countries: u.role === 'super_admin' ? [...COUNTRY_CODES] : u.countries,
        you: u.id === me,
      })),
    };
  };
  const credentials = async (email: string) => {
    const password = randomBytes(15).toString('base64url');
    const secret = newTotpSecret();
    return {
      stored: { passwordHash: await hashPassword(password), totpSecret: deps.vault.encrypt(secret) },
      login: {
        email,
        password,
        totpKey: secret,
        totpUrl: `otpauth://totp/KIOSK%20Admin:${encodeURIComponent(email)}?secret=${secret}&issuer=KIOSK%20Admin`,
      },
    };
  };
  api.route({
    ...settings,
    method: 'get',
    path: '/v1/admin/staff',
    summary: 'KIOSK staff',
    response: adminStaff,
    handler: async (_input, req) => staffList(adminOf(req).user.id),
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/staff',
    summary: 'Add a staff member. Their password and authenticator key are shown once.',
    status: 201,
    body: inviteBody,
    response: newLogin,
    handler: async ({ body }, req) => {
      await needPower(req, 'staff');
      if (await AdminUser.exists({ email: body.email }))
        throw new ApiError(409, 'EMAIL_TAKEN', 'Someone already has that email.');
      const { stored, login } = await credentials(body.email);
      await act(req, `Added a staff member (${body.role})`, body.email, (session) =>
        AdminUser.create([{ ...body, ...stored }], { session }),
      );
      return login;
    },
  });
  api.route({
    ...settings,
    method: 'patch',
    path: '/v1/admin/staff/:id',
    summary: 'Change someone’s role, or stop them signing in. Takes effect at once.',
    params: id,
    body: staffBody,
    response: adminStaff,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'staff');
      const me = adminOf(req).user.id;
      // So there is always at least one Super Admin: the one making the change.
      if (me === params.id)
        throw new ApiError(409, 'NOT_YOURSELF', 'Another Super Admin has to change your account.');
      const user = await AdminUser.findById(params.id);
      if (!user) throw notFound('Staff member not found.');
      await act(
        req,
        `Set role to ${body.role}, ${body.active ? 'active' : 'deactivated'}`,
        user.email,
        async (session) => {
          await AdminUser.updateOne({ id: user.id }, { $set: body }, { session });
          await AdminSession.deleteMany({ adminUserId: user.id }, { session });
        },
      );
      return staffList(me);
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/staff/:id/reset',
    summary: 'New password and authenticator key for someone who lost theirs',
    params: id,
    response: newLogin,
    handler: async ({ params }, req) => {
      await needPower(req, 'staff');
      const user = await AdminUser.findById(params.id);
      if (!user) throw notFound('Staff member not found.');
      const { stored, login } = await credentials(user.email);
      await act(req, 'Reset a staff sign-in', user.email, async (session) => {
        await AdminUser.updateOne(
          { id: user.id },
          { $set: { ...stored, failedAttempts: 0, lastTotpStep: 0 }, $unset: { lockedUntil: 1 } },
          { session },
        );
        await AdminSession.deleteMany({ adminUserId: user.id }, { session });
      });
      return login;
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/me/password',
    summary: 'Choose your own password. Other sessions are signed out.',
    body: passwordBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { user, tokenHash } = adminOf(req);
      await consume(`admin-password:${user.id}`, 5, 900);
      const { passwordHash } = await AdminUser.findById(user.id).select('+passwordHash').orFail();
      if (!(await verify(passwordHash, body.current)))
        throw new ApiError(400, 'WRONG_PASSWORD', 'Your current password isn’t right.');
      const next = await hashPassword(body.next);
      await act(req, 'Changed own password', user.email, async (session) => {
        await AdminUser.updateOne({ id: user.id }, { $set: { passwordHash: next } }, { session });
        await AdminSession.deleteMany({ adminUserId: user.id, tokenHash: { $ne: tokenHash } }, { session });
      });
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/live-ticket',
    summary: 'Opens one live connection within a minute, so the session token never reaches the browser',
    response: ticketResponse,
    handler: async (_input, req) => ({
      url: deps.env.PUBLIC_API_URL ?? `http://localhost:${deps.env.PORT}`,
      ticket: makeTicket(deps, adminOf(req).user.id),
    }),
  });
}
