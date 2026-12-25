import { CLOSED_ORDER_STATUSES, type LicenceStatus } from '@kiosk/shared-types';
import { windowsText, zoneOffset } from '@kiosk/utilities';
import {
  adminCategories,
  adminLicences,
  adminRestricted,
  categoriesBody,
  categoryBody,
  categoryKey,
  inOrder,
  licenceDecision,
  linkResponse,
  newCategoryBody,
  objectId,
  okResponse,
  pageQuery,
  withdrawLicenceBody,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Deps } from '../app';
import { isDuplicate } from '../db';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import * as t from '../models';
import { Business, CategoryRow, Order } from '../models/marketplace';
import { Licence, RestrictedEvent } from '../models/restricted';
import { categoryRows, toInfo } from '../services/categories';
import { configAt, saveConfig } from '../services/config';
import {
  blockersOf,
  dayOf,
  endOfDay,
  followLicence,
  noted,
  restrictedNow,
  tellOwner,
  toLicence,
} from '../services/restricted';
import { act, like, may, needPower, PAGE, paging, record } from './console';

const REAL = { review: false };
const DAY = 86_400_000;

/** The kinds of shop, licences, and goods with a minimum age. */
export function consoleGoodsRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const common = { tag: 'Admin', security: 'admin' } as const;

  // ---- Categories ----
  const categories = { ...common, use: requireSection('categories'), response: adminCategories } as const;
  const list = async (mayRestrict: boolean): Promise<z.input<typeof adminCategories>> => {
    const [config, all, [mains, subs]] = await Promise.all([
      configAt('catalog'),
      categoryRows(),
      Promise.all([
        Business.totals<{ id: string; n: number }>(
          { id: sql`${t.businesses.category}`, n: sql`count(*)` },
          { status: 'active', ...REAL },
          sql`group by 1`,
        ),
        Business.totals<{ id: string; n: number }>(
          { id: sql`unnest(${t.businesses.subcategories})`, n: sql`count(*)` },
          { status: 'active', ...REAL },
          sql`group by 1`,
        ),
      ]),
    ]);
    return {
      categories: inOrder(config.order, all).map((c) => ({
        ...toInfo(c),
        businesses: (c.parentKey ? subs : mains).find((x) => x.id === c.key)?.n ?? 0,
        shown: !config.hidden.includes(c.key),
        active: c.active,
      })),
      mayRestrict,
    };
  };
  api.route({
    ...categories,
    method: 'get',
    path: '/v1/admin/categories',
    summary: 'Categories in the order customers see them, with what is under each',
    handler: async (_input, req) => list(may(req, 'restricted')),
  });
  api.route({
    ...categories,
    method: 'put',
    path: '/v1/admin/categories',
    summary: 'Change the order, or hide a category in this country',
    body: categoriesBody,
    handler: async ({ body }, req) => {
      const known = new Set((await categoryRows()).map((c) => c.key));
      if ([...body.order, ...body.hidden].some((key) => !known.has(key)))
        throw new ApiError(400, 'NO_CATEGORY', 'That list has a category in it that KIOSK doesn’t have.');
      await act(
        req,
        'Changed the categories',
        body.hidden.length ? `Hidden: ${body.hidden.join(', ')}` : 'All shown',
        (session) => saveConfig('catalog', body, new Date(), adminOf(req).user.email, undefined, session),
      );
      return list(may(req, 'restricted'));
    },
  });

  const parentOf = async (parent: string | null, own?: string) => {
    if (!parent) return undefined;
    const row = await CategoryRow.findOne({ key: parent });
    // Two levels only: a kind of shop, and what is under it.
    if (!row || row.parentKey || parent === own)
      throw new ApiError(400, 'NO_CATEGORY', 'Choose a main category for it to go under.');
    if (own && (await CategoryRow.exists({ parentKey: own })))
      throw new ApiError(409, 'HAS_MORE', 'This has categories under it, so it can’t go under another.');
    return row;
  };
  api.route({
    ...categories,
    method: 'post',
    path: '/v1/admin/categories',
    kind: 'create',
    summary: 'Add a category, or one under another',
    status: 201,
    body: newCategoryBody,
    handler: async ({ body: { parent, ...fields } }, req) => {
      const under = await parentOf(parent);
      // Something under a restricted category that isn't restricted would be a way round the licence.
      if (fields.restricted !== (under?.restricted ?? false)) await needPower(req, 'restricted');
      const words = fields.label
        .toLowerCase()
        .normalize('NFD')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^[^a-z]+|_+$/g, '')
        .slice(0, 40);
      const key = categoryKey.safeParse(words);
      if (!key.success) throw new ApiError(400, 'BAD_NAME', 'Use a name with at least two letters in it.');
      try {
        await act(
          req,
          'Added a category',
          `${fields.label}${under ? `, under ${under.label}` : ''}`,
          async (session) => {
            const last = await CategoryRow.findOne().sort({ sort: -1 }).session(session);
            return CategoryRow.create(
              { ...fields, key: key.data, parentKey: under?.key, sort: (last?.sort ?? 0) + 1 },
              { session },
            );
          },
          { after: { key: key.data, parent, ...fields } },
        );
      } catch (err) {
        if (isDuplicate(err)) throw new ApiError(409, 'TAKEN', 'There is already a category like that.');
        throw err;
      }
      return list(may(req, 'restricted'));
    },
  });
  api.route({
    ...categories,
    method: 'patch',
    path: '/v1/admin/categories/:key',
    kind: 'edit',
    summary: 'Rename, move, restrict or switch off a category. Shops that have it keep it.',
    params: z.object({ key: categoryKey }),
    body: categoryBody,
    handler: async ({ params, body: { reason, parent, ...fields } }, req) => {
      const before = await CategoryRow.findOne({ key: params.key });
      if (!before) throw notFound('Category not found.');
      const under = await parentOf(parent ?? null, before.key);
      if (fields.restricted !== undefined && fields.restricted !== before.restricted)
        await needPower(req, 'restricted');
      await act(
        req,
        fields.active === false ? 'Switched off a category' : 'Changed a category',
        before.label,
        (session) =>
          CategoryRow.updateOne(
            { key: before.key },
            {
              $set: { ...fields, ...(under && { parentKey: under.key }) },
              ...(parent === null && { $unset: { parentKey: 1 } }),
            },
            { session },
          ),
        { reason, before: toInfo(before), after: { ...fields, ...(parent !== undefined && { parent }) } },
      );
      return list(may(req, 'restricted'));
    },
  });

  // ---- Licences ----
  const compliance = { ...common, use: requireSection('compliance') } as const;
  const licenceId = z.object({ id: objectId });
  const licenceNamed = async (id: string) => {
    const licence = await Licence.findById(id);
    if (!licence) throw notFound('Licence not found.');
    return { licence, business: await Business.findById(licence.businessId).orFail() };
  };
  api.route({
    ...compliance,
    method: 'get',
    path: '/v1/admin/licences',
    summary: 'Licences to sell age-restricted goods, by where they have got to',
    query: pageQuery,
    response: adminLicences,
    handler: async ({ query }) => {
      const views: Record<string, object> = {
        ...Object.fromEntries(
          (['pending', 'approved', 'rejected', 'expired', 'withdrawn'] satisfies LicenceStatus[]).map(
            (status) => [status, { status }],
          ),
        ),
        soon: { status: 'approved', expiresAt: { $lte: new Date(Date.now() + 30 * DAY) } },
      };
      const shops = query.q ? await Business.distinct('id', { name: like(query.q) }) : [];
      const match = {
        ...views[query.view],
        ...(query.q && { $or: [{ number: like(query.q) }, { businessId: { $in: shops } }] }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total] = await Promise.all([
        Licence.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Licence.count(match),
      ]);
      const names = await Business.find({ id: { $in: found.map((l) => l.businessId) } }).select('name');
      return {
        rows: found.map((l) => ({
          ...toLicence(l),
          businessId: l.businessId,
          business: names.find((b) => b.id === l.businessId)?.name ?? '',
          decidedBy: l.decidedBy ?? null,
          decidedAt: l.decidedAt?.toISOString() ?? null,
        })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
  api.route({
    ...compliance,
    method: 'post',
    path: '/v1/admin/licences/:id/link',
    kind: 'view',
    summary: 'A link to the licence that stops working after five minutes',
    params: licenceId,
    response: linkResponse,
    handler: async ({ params }, req) => {
      await needPower(req, 'licences');
      const { licence, business } = await licenceNamed(params.id);
      await record(req, 'Viewed a licence', `${business.name}: ${licence.kind}`, undefined, {
        subject: ['business', business.id],
        sensitive: true,
      });
      return { url: await deps.storage.getUrl(licence.fileKey) };
    },
  });
  api.route({
    ...compliance,
    method: 'post',
    path: '/v1/admin/licences/:id/decide',
    kind: 'edit',
    summary: 'Approve a licence that was checked with whoever issued it, or say what is wrong with it',
    params: licenceId,
    body: licenceDecision,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'licences');
      const { licence, business } = await licenceNamed(params.id);
      const by = adminOf(req).user.email;
      const yes = body.decision === 'approve';
      const expiresAt = yes ? endOfDay(body.expiresOn, zoneOffset()) : licence.expiresAt;
      if (yes && expiresAt <= new Date())
        throw new ApiError(400, 'EXPIRED', 'That licence has run out, so it can’t be approved.');
      const note = yes ? body.checkedWith : body.reason;
      const status = yes ? ('approved' as const) : ('rejected' as const);
      const back = await act(
        req,
        yes ? 'Approved a licence' : 'Turned down a licence',
        `${business.name}: ${licence.kind} ${licence.number}`,
        async (session) => {
          const done = await Licence.updateOne(
            { id: licence.id, status: 'pending' },
            { $set: { status, note, expiresAt, decidedBy: by, decidedAt: new Date() } },
            { session },
          );
          if (!done.matchedCount)
            throw new ApiError(409, 'ALREADY_DECIDED', 'This licence has already been decided.');
          await noted(
            yes ? 'licence_approved' : 'licence_rejected',
            { businessId: business.id, licenceId: licence.id, by, detail: `${licence.kind}: ${note}` },
            session,
          );
          return yes ? followLicence(business.id, by, session) : null;
        },
        {
          subject: ['business', business.id],
          reason: note,
          before: { status: licence.status, expiresOn: dayOf(licence) },
          after: { status, expiresOn: dayOf({ expiresAt }) },
        },
      );
      deps.background(
        tellOwner(
          deps,
          business.id,
          yes ? 'Your licence is approved' : 'Your licence wasn’t approved',
          yes
            ? `KIOSK has approved the ${licence.kind} for ${business.name}.${back === 'restored' ? ' Your shop can open again.' : ''}`
            : `The ${licence.kind} for ${business.name} wasn’t approved: ${note}. You can send another in the app.`,
        ),
        'Licence decision',
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...compliance,
    method: 'post',
    path: '/v1/admin/licences/:id/withdraw',
    kind: 'delete',
    summary: 'Stop accepting a licence. A shop that is for these goods is paused at once.',
    params: licenceId,
    body: withdrawLicenceBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'licences');
      const { licence, business } = await licenceNamed(params.id);
      const by = adminOf(req).user.email;
      const what = await act(
        req,
        'Withdrew a licence',
        `${business.name}: ${licence.kind} ${licence.number}`,
        async (session) => {
          const done = await Licence.updateOne(
            { id: licence.id, status: 'approved' },
            { $set: { status: 'withdrawn', note: body.reason, decidedBy: by, decidedAt: new Date() } },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'NO_CHANGE', 'This licence isn’t in use.');
          await noted(
            'licence_withdrawn',
            { businessId: business.id, licenceId: licence.id, by, detail: body.reason },
            session,
          );
          return followLicence(business.id, by, session);
        },
        { subject: ['business', business.id], reason: body.reason, before: { status: 'approved' } },
      );
      deps.background(
        tellOwner(
          deps,
          business.id,
          'A licence was withdrawn',
          `KIOSK no longer accepts the ${licence.kind} for ${business.name}: ${body.reason}.${what === 'stopped' ? ' Your shop is paused.' : ''}`,
        ),
        'Licence withdrawn',
      );
      return { ok: true as const };
    },
  });

  // ---- Watching what is sold ----
  api.route({
    ...compliance,
    method: 'get',
    path: '/v1/admin/restricted',
    summary: 'The rules in force for age-restricted goods, and everything that happened with them',
    response: adminRestricted,
    handler: async () => {
      const { config, live, sellers } = await restrictedNow();
      const aged = { idAge: { $exists: true }, ...REAL };
      const month = new Date(Date.now() - 30 * DAY);
      const [waiting, soon, stopped, open, refused, orders, events] = await Promise.all([
        Licence.count({ status: 'pending' }),
        Licence.count({
          status: 'approved',
          expiresAt: { $gt: new Date(), $lte: new Date(Date.now() + 30 * DAY) },
        }),
        Business.count({ licenceStop: true, status: 'suspended' }),
        Order.count({ ...aged, status: { $nin: CLOSED_ORDER_STATUSES } }),
        RestrictedEvent.count({ kind: 'not_handed_over', at: { $gte: month } }),
        Order.find(aged).sort({ createdAt: -1 }).limit(50),
        RestrictedEvent.find().sort({ at: -1, id: -1 }).limit(100),
      ]);
      const [shops, named] = await Promise.all([
        Business.find({
          id: { $in: [...orders, ...events].flatMap((x) => x.businessId ?? []) },
        }).select('name'),
        Order.find({ id: { $in: events.flatMap((e) => e.orderId ?? []) } }).select('number'),
      ]);
      const shop = (id: string | undefined) => shops.find((b) => b.id === id)?.name ?? null;
      return {
        live,
        blockers: blockersOf(config),
        minimumAge: config.minimumAge,
        licences: config.licences,
        places: config.places.map((p) => ({
          region: p.region,
          hours: windowsText(p.hours),
          except: p.except,
        })),
        legal: config.legal,
        figures: {
          licensedShops: sellers.length,
          waitingLicences: waiting,
          expiringSoon: soon,
          stoppedShops: stopped,
          openOrders: open,
          refusedAtDoor: refused,
        },
        orders: orders.map((o) => ({
          id: o.id,
          number: o.number,
          business: shop(o.businessId) ?? '',
          estate: o.address?.estate ?? null,
          status: o.status,
          idAge: o.idAge!,
          idChecked: Boolean(o.idCheckedAt),
          placedAt: o.createdAt.toISOString(),
        })),
        events: events.map((e) => {
          const order = named.find((o) => o.id === e.orderId);
          return {
            id: e.id,
            kind: e.kind,
            business: shop(e.businessId),
            order: order ? { id: order.id, number: order.number } : null,
            // Staff are named. Customers, riders and shops are only an account here.
            by: e.by.includes('@') || e.by.startsWith('system:') ? e.by : `Account ${e.by.slice(-6)}`,
            detail: e.detail,
            at: e.at.toISOString(),
          };
        }),
      };
    },
  });
}
