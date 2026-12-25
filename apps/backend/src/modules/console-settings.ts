import { sql } from 'drizzle-orm';
import { type DocOf } from '../database/model';
import type { commissionRule } from '@kiosk/validation';
import { type DocumentType } from '@kiosk/shared-types';
import {
  adminExpiring,
  adminSettings,
  commissionBody,
  CONFIG,
  CONFIG_KEYS,
  CONFIG_LABELS,
  configBody,
  draftBody,
  FINANCIAL_KEYS,
  previewBody,
  previewResponse,
  restoreBody,
  type ConfigKey,
  objectId,
  okResponse,
  myDetailsBody,
  passwordBody,
  planForBody,
  reminderBody,
  ticketResponse,
} from '@kiosk/validation';
import { verify } from '@node-rs/argon2';
import type { Request } from 'express';
import { kenyaTime } from '../services/reports';
import { z } from 'zod';
import { newId } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import { ConfigDraft } from '../models/care';
import { AdminSession, AdminUser } from '../models/admin';
import { CommissionRule, ConfigVersion } from '../models/finance';
import { Account, RoleGrant } from '../models/identity';
import { CategoryRow, Business, Rider } from '../models/marketplace';
import { hashPassword } from '../services/admin-auth';
import {
  addCommissionRule,
  checkRule,
  checkValue,
  configAt,
  differences,
  notPast,
  pickRate,
  saveConfig,
  upgrade,
} from '../services/config';
import { categoryRows } from '../services/categories';
import { losingRows, marginNow } from '../services/margin';
import { choosePlan } from '../services/growth';
import { notify } from '../services/notify';
import { consume } from '../services/rate-limit';
import { makeTicket } from '../services/tracking';
import { act, needPower, record, twoPeople } from './console';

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

  // ---- Compliance ----
  const compliance = { ...common, use: requireSection('compliance') } as const;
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
    const [versions, rules, kinds] = await Promise.all([
      ConfigVersion.find().sort({ effectiveFrom: -1, id: -1 }),
      CommissionRule.find().sort({ effectiveFrom: -1, id: -1 }),
      categoryRows(),
    ]);
    const shops = await Business.find({ id: { $in: rules.flatMap((r) => r.businessId ?? []) } }).select(
      'name',
    );
    const label = (key: string) => kinds.find((c) => c.key === key)?.label ?? key;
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
        byCategory: kinds
          .filter((c) => !c.parentKey)
          .map(({ key: category }) => ({
            category,
            pct: pickRate(rules, { id: newId(), category }, now).pct,
          })),
        rules: rules.slice(0, 200).map((r) => toRule(r, who(r), rules)),
      },
      margins: await marginNow(),
      drafts: (await ConfigDraft.find().sort({ createdAt: -1 }).limit(50)).map((d) => ({
        id: d.id,
        key: d.key as ConfigKey,
        value: d.value,
        effectiveFrom: d.effectiveFrom?.toISOString() ?? null,
        reason: d.reason,
        by: d.by,
        at: d.createdAt.toISOString(),
      })),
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
  const needsSecond = async (key: ConfigKey, value: Record<string, unknown>) =>
    // Anyone who could loosen the rule about two people alone could then do the rest alone too.
    key === 'approvals' ||
    // Nobody opens the sale of alcohol alone. Stopping it is for whoever notices first.
    (key === 'restricted' && value.on !== false) ||
    (FINANCIAL_KEYS.includes(key) && (await configAt('approvals')).pricing);
  const publishing = z.object({
    key: z.enum(CONFIG_KEYS),
    value: z.record(z.string(), z.unknown()),
    effectiveFrom: z.string().optional(),
    note: z.string(),
    acceptLoss: z.boolean().optional(),
  });
  type Publishing = z.infer<typeof publishing>;
  /** Agreeing can take longer than the start time allowed for. It never starts before it was agreed to. */
  const startOf = (from: string | undefined) => new Date(Math.max(Date.now(), from ? Date.parse(from) : 0));
  const checkLoss = async ({ key, value, acceptLoss }: Publishing, from: Date) => {
    const losing = await losingRows(key, value, from);
    if (losing.length && !acceptLoss)
      throw new ApiError(
        409,
        'NEGATIVE_MARGIN',
        `KIOSK would lose money on these deliveries: ${losing.join('; ')}. Confirm that you mean it, or change the prices.`,
      );
    return losing;
  };
  const publishNow = twoPeople(deps, 'config', publishing, async (req, input) => {
    const { key, value, note } = input;
    if (key === 'approvals' || key === 'features') await needPower(req, 'staff');
    if (key === 'restricted') await needPower(req, 'restricted');
    const from = startOf(input.effectiveFrom);
    const losing = await checkLoss(input, from);
    const before = await configAt(key);
    await act(
      req,
      `Changed ${CONFIG_LABELS[key]}: ${note}`,
      `from ${from.toISOString()}${losing.length ? `, accepting a loss on: ${losing.join('; ')}` : ''}`,
      (session) => saveConfig(key, value, from, adminOf(req).user.email, note, session),
      { subject: ['config', key], reason: note, before, after: value },
    );
  });
  const publish = async (req: Request, input: Publishing) => {
    await needPower(req, 'prices');
    if (input.key === 'approvals' || input.key === 'features') await needPower(req, 'staff');
    if (input.key === 'restricted') await needPower(req, 'restricted');
    if (input.effectiveFrom) notPast(new Date(input.effectiveFrom));
    checkValue(input.key, input.value);
    const from = startOf(input.effectiveFrom);
    const losing = await checkLoss(input, from);
    const changes = differences(await configAt(input.key), input.value);
    return publishNow(req, await needsSecond(input.key, input.value), input, {
      title: `Change ${CONFIG_LABELS[input.key]}`,
      detail: [
        ...changes.slice(0, 12).map((c) => `${c.what}: ${c.before} → ${c.after}`),
        ...(changes.length > 12 ? [`and ${changes.length - 12} more`] : []),
        `Starts ${input.effectiveFrom ? kenyaTime(from) : 'as soon as it is approved'}`,
        ...(losing.length ? [`Loses money on ${losing.join('; ')}`] : []),
      ].join('\n'),
      subject: ['config', input.key],
      reason: input.note,
    });
  };
  const shown = async ({ waiting }: { waiting?: string }) => ({ ...(await readSettings()), waiting });
  const key = z.object({ key: z.enum(CONFIG_KEYS).exclude(['catalog']) });

  api.route({
    ...settings,
    method: 'put',
    path: '/v1/admin/settings/:key',
    summary:
      'Change one group of rates from now or a later date. Placed orders keep their amounts. Rates that move money need a second person.',
    params: key,
    body: configBody,
    response: adminSettings,
    handler: async ({ params, body }, req) => shown(await publish(req, { key: params.key, ...body })),
  });
  api.route({
    ...common,
    use: requireSection('settings', 'view'),
    method: 'post',
    path: '/v1/admin/settings/:key/preview',
    kind: 'view',
    summary: 'What a change would do, without making it',
    params: key,
    body: previewBody,
    response: previewResponse,
    handler: async ({ params, body }) => {
      checkValue(params.key, body.value);
      return {
        changes: differences(await configAt(params.key), body.value),
        losing: await losingRows(params.key, body.value, startOf(body.effectiveFrom)),
        needsSecond: await needsSecond(params.key, body.value),
      };
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/settings/:key/restore',
    summary: 'Go back to an earlier version, by publishing it again as a new one',
    params: key,
    body: restoreBody,
    response: adminSettings,
    handler: async ({ params, body }, req) => {
      const old = await ConfigVersion.findOne({ id: body.version, key: params.key });
      if (!old) throw notFound('Version not found.');
      return shown(
        await publish(req, {
          key: params.key,
          value: CONFIG[params.key].parse(upgrade(params.key, old.value)),
          note: `Back to the version of ${kenyaTime(old.effectiveFrom)}: ${body.note}`,
          acceptLoss: body.acceptLoss,
        }),
      );
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/drafts',
    summary: 'Keep a change to finish later. Nothing changes until it is published.',
    body: draftBody,
    response: adminSettings,
    handler: async ({ body }, req) => {
      await needPower(req, 'prices');
      checkValue(body.key, body.value);
      const { email } = adminOf(req).user;
      await act(
        req,
        `Saved a draft of ${CONFIG_LABELS[body.key]}`,
        body.reason || 'No reason yet',
        (session) =>
          ConfigDraft.create(
            {
              ...body,
              effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : undefined,
              by: email,
            },
            { session },
          ),
        { subject: ['config', body.key], after: body.value },
      );
      return readSettings();
    },
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/drafts/:id/discard',
    summary: 'Throw a draft away',
    params: id,
    response: adminSettings,
    handler: async ({ params }, req) => {
      await needPower(req, 'prices');
      const draft = await ConfigDraft.findById(params.id);
      if (!draft) throw notFound('Draft not found.');
      await act(
        req,
        'Threw away a draft',
        CONFIG_LABELS[draft.key as ConfigKey],
        (session) => ConfigDraft.deleteOne({ id: draft.id }, { session }),
        { subject: ['config', draft.key], before: draft.value },
      );
      return readSettings();
    },
  });

  const addRate = twoPeople(deps, 'commission', commissionBody, async (req, body) => {
    if (body.category && !(await CategoryRow.exists({ key: body.category, parentKey: { $exists: false } })))
      throw notFound('Category not found.');
    const business = body.businessId ? await Business.findById(body.businessId) : null;
    const from = startOf(body.effectiveFrom);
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
      {
        subject: business ? ['business', business.id] : ['config', 'commission'],
        reason: body.note,
        after: { pct: body.pct, kind: body.kind, until: body.effectiveTo },
      },
    );
  });
  api.route({
    ...settings,
    method: 'post',
    path: '/v1/admin/commission',
    summary: 'Add a commission rate for everyone, a category or one business. It needs a second person.',
    status: 201,
    body: commissionBody,
    response: adminSettings,
    handler: async ({ body }, req) => {
      await needPower(req, 'prices');
      if (body.category && body.businessId)
        throw new ApiError(400, 'PICK_ONE', 'Choose a category or a business, not both.');
      const business = body.businessId ? await Business.findById(body.businessId) : null;
      if (body.businessId && !business) throw notFound('Business not found.');
      if (body.effectiveFrom) notPast(new Date(body.effectiveFrom));
      const who = business?.name ?? body.category ?? 'every category';
      checkRule({
        kind: body.kind,
        effectiveFrom: startOf(body.effectiveFrom),
        effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : undefined,
      });
      return shown(
        await addRate(req, (await configAt('approvals')).pricing, body, {
          title: `${body.pct}% ${body.kind} commission for ${who}`,
          detail: `Starts ${body.effectiveFrom ? kenyaTime(new Date(body.effectiveFrom)) : 'as soon as it is approved'}${body.effectiveTo ? `, ends ${kenyaTime(new Date(body.effectiveTo))}` : ''}`,
          subject: business ? ['business', business.id] : ['config', `commission:${body.category ?? 'all'}`],
          reason: body.note,
        }),
      );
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
      await record(req, `Set the plan to ${body.plan}`, business.name, undefined, {
        subject: ['business', business.id],
        reason: body.reason,
        after: { plan: body.plan, price: body.price },
      });
      return { ok: true as const };
    },
  });

  // ---- Staff ----
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'post',
    path: '/v1/admin/me/password',
    summary: 'Choose your own password. Other sessions are signed out.',
    body: passwordBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { user, sessionId } = adminOf(req);
      await consume(`admin-password:${user.id}`, 5, 900);
      const { passwordHash } = await AdminUser.findById(user.id).select('+passwordHash').orFail();
      if (!(await verify(passwordHash, body.current)))
        throw new ApiError(400, 'WRONG_PASSWORD', 'Your current password isn’t right.');
      const next = await hashPassword(body.next);
      await act(req, 'Changed own password', user.email, async (session) => {
        await AdminUser.updateOne({ id: user.id }, { $set: { passwordHash: next } }, { session });
        await AdminSession.deleteMany({ adminUserId: user.id, id: { $ne: sessionId } }, { session });
      });
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: adminSignedIn,
    method: 'patch',
    path: '/v1/admin/me/details',
    summary: 'Your own name and phone. Your email, role and status are for someone else to change.',
    body: myDetailsBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { user } = adminOf(req);
      await act(
        req,
        'Changed own details',
        user.email,
        (session) =>
          AdminUser.updateOne(
            { id: user.id },
            body.phone
              ? { $set: { name: body.name, phone: body.phone } }
              : { $set: { name: body.name }, $unset: { phone: 1 } },
            { session },
          ),
        {
          subject: ['staff', user.id],
          before: { name: user.name, phone: user.phone ?? null },
          after: body,
        },
      );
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
