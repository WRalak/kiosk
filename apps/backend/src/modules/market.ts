import { transaction } from '../db';
import { here, VEHICLES } from '@kiosk/shared-types';
import {
  groupBody,
  groupCode,
  groupItemsBody,
  groupResponse,
  marketResponse,
  okResponse,
} from '@kiosk/validation';
import type { Request } from 'express';
import { randomInt } from 'node:crypto';
import type { z } from 'zod';
import type { DocOf } from '../database/model';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Zone } from '../models/commerce';
import { Account } from '../models/identity';
import { Business, GroupBasket, Product } from '../models/marketplace';
import { shownCategories } from '../services/categories';
import { configAt } from '../services/config';
import { openCountries, paymentMethods } from '../services/countries';
import { isReviewer } from '../services/orders';
import { priceLines } from '../services/pricing';
import { consume } from '../services/rate-limit';
import { centreOf } from '../services/zones';

/** No 0, 1, I or O, so a code can be read out over the phone. */
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const MAX_PEOPLE = 20;

export function marketRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);

  api.route({
    method: 'get',
    path: '/v1/market',
    summary: 'This country’s neighbourhoods, languages, categories and ways to pay',
    tag: 'Catalog',
    security: 'public',
    response: marketResponse,
    handler: async () => {
      const [open, zones, languages, shown, methods] = await Promise.all([
        openCountries(),
        Zone.find({ active: true }).sort({ city: 1, estate: 1 }),
        configAt('languages'),
        shownCategories(),
        paymentMethods(deps),
      ]);
      return {
        country: here().code,
        open,
        languages: languages.on,
        paymentMethods: methods,
        categories: shown.categories,
        categoryList: shown.list,
        // Apps from before riders could walk can't read a way to travel they don't know. New ones have the list.
        vehicles: VEHICLES.filter((v) => v !== 'on_foot'),
        zones: zones.map((z) => {
          const [lng, lat] = centreOf(z);
          return { estate: z.estate, city: z.city, region: z.region, lng: lng!, lat: lat! };
        }),
      };
    },
  });

  // ---- Group orders: friends or neighbours choose together, one person pays ----
  const common = { tag: 'Customer', security: 'session', use: requireRole('customer') } as const;
  type GroupDoc = DocOf<typeof GroupBasket>;
  const find = async (code: string) => {
    const group = await GroupBasket.findOne({ code, expiresAt: { $gt: new Date() } });
    if (!group) throw notFound('That group order has ended, or the code is wrong.');
    return group;
  };

  const view = async (group: GroupDoc, req: Request): Promise<z.input<typeof groupResponse>> => {
    const me = auth(req).account.id;
    const ids = [group.hostId, ...group.people.map((p) => p.accountId)];
    const [business, people, products] = await Promise.all([
      Business.findById(group.businessId).orFail(),
      Account.find({ id: { $in: ids } }).select('name'),
      Product.find({
        id: { $in: group.people.flatMap((p) => p.items.map((i) => i.productId)) },
        businessId: group.businessId,
      }),
    ]);
    // First names only: a code can reach people who don't know each other.
    const name = (id: (typeof ids)[number]) =>
      people.find((p) => p.id === id)?.name?.split(' ')[0] || 'Someone';
    const shown = group.people.map((person) => {
      const items = person.items.flatMap((i) => {
        const pick = {
          productId: String(i.productId),
          variant: i.variant ?? undefined,
          addons: i.addons,
          note: i.note ?? undefined,
          measurements: i.measurements,
          qty: i.qty,
        };
        try {
          const [line] = priceLines([pick], products);
          const { product, unitPrice } = line!;
          return [
            {
              ...pick,
              variant: i.variant ?? null,
              note: i.note ?? null,
              name: product.name,
              total: unitPrice * i.qty,
            },
          ];
        } catch (err) {
          // Sold out or changed since they chose it.
          if (err instanceof ApiError) return [];
          throw err;
        }
      });
      return {
        name: name(person.accountId),
        you: person.accountId === me,
        items,
        total: items.reduce((n, i) => n + i.total, 0),
      };
    });
    return {
      code: group.code,
      businessId: String(group.businessId),
      businessName: business.name,
      host: group.hostId === me,
      hostName: name(group.hostId),
      status: group.status,
      expiresAt: group.expiresAt.toISOString(),
      people: shown,
      total: shown.reduce((n, p) => n + p.total, 0),
    };
  };

  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/groups',
    summary: 'Start choosing together from one shop',
    status: 201,
    body: groupBody,
    response: groupResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      await consume(`group:${account.id}`, 10, 3600);
      const business = await Business.exists({
        id: body.businessId,
        status: 'active',
        review: isReviewer(deps, account.phone),
      });
      if (!business) throw notFound('Business not found.');
      const group = await GroupBasket.create({
        code: newCode(),
        hostId: account.id,
        businessId: body.businessId,
        people: [{ accountId: account.id, items: [] }],
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      return view(group, req);
    },
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/customer/groups/:code',
    summary: 'What everyone has chosen',
    params: groupCode,
    response: groupResponse,
    handler: async ({ params }, req) => {
      // Codes are long, but nobody should get to try many.
      await consume(`group-look:${auth(req).account.id}`, 600, 3600);
      return view(await find(params.code), req);
    },
  });
  api.route({
    ...common,
    method: 'put',
    path: '/v1/customer/groups/:code/items',
    summary: 'What you would like. It replaces what you chose before.',
    params: groupCode,
    body: groupItemsBody,
    response: groupResponse,
    handler: async ({ params, body }, req) => {
      const accountId = auth(req).account.id;
      const group = await find(params.code);
      const products = await Product.find({
        id: { $in: body.items.map((i) => i.productId) },
        businessId: group.businessId,
      });
      // Refuses anything that shop doesn't sell. Prices are only for show here.
      priceLines(body.items, products);
      // The row is locked, so two people choosing at the same moment can't undo each other.
      await transaction(async (session) => {
        const open = await GroupBasket.findOne({ id: group.id, status: 'open' }).session(session).forUpdate();
        const people = open?.people ?? [];
        const mine = people.find((p) => p.accountId === accountId);
        if (!mine && !body.items.length) return;
        if (!open || (!mine && people.length >= MAX_PEOPLE))
          throw new ApiError(409, 'GROUP_CLOSED', 'This group order is closed or full.');
        const items = body.items.map((i) => ({ ...i, addons: i.addons ?? [] }));
        if (mine) mine.items = items;
        else people.push({ accountId, items });
        await GroupBasket.updateOne({ id: open.id }, { $set: { people } }, { session });
      });
      return view(await find(params.code), req);
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/customer/groups/:code/close',
    summary: 'Stop new choices, so the host can take everything to checkout',
    params: groupCode,
    response: groupResponse,
    handler: async ({ params }, req) => {
      const group = await find(params.code);
      if (group.hostId !== auth(req).account.id)
        throw new ApiError(403, 'NOT_HOST', 'Only the person who started it can close it.');
      await GroupBasket.updateOne({ id: group.id }, { $set: { status: 'closed' } });
      return view(await find(params.code), req);
    },
  });
  api.route({
    ...common,
    method: 'delete',
    path: '/v1/customer/groups/:code',
    summary: 'Cancel a group order you started',
    params: groupCode,
    response: okResponse,
    handler: async ({ params }, req) => {
      await GroupBasket.deleteOne({ code: params.code, hostId: auth(req).account.id });
      return { ok: true as const };
    },
  });
}
