import { sql } from 'drizzle-orm';
import type { AdminSection } from '@kiosk/shared-types';
import {
  adminBusinessBoard,
  adminCustomerBoard,
  adminFinanceNow,
  adminNow,
  adminRiderBoard,
  adminRiderNow,
  adminSalesBoard,
  adminSecurity,
  boardQuery,
  objectId,
} from '@kiosk/validation';
import { z } from 'zod';
import type { Deps } from '../app';
import * as t from '../models';
import type { Api } from '../http/route';
import { checkSection, guards } from '../middleware/auth';
import { AdminSession, AdminUser, AuditLog } from '../models/admin';
import { SignInEvent } from '../models/identity';
import { Order } from '../models/marketplace';
import { NEW_PLACE } from '../services/admin-auth';
import {
  businessBoard,
  customerBoard,
  financeNow,
  riderBoard,
  riderNow,
  salesBoard,
} from '../services/boards';
import { figuresNow, OPEN, problemsNow } from '../services/now';
import { can } from './console';
import { orderRows } from './console-ops';

const DAY = 86_400_000;

/** The dashboards. Every figure is counted when it is asked for, from the same records the pages below it show. */
export function consoleBoardRoutes(api: Api, deps: Deps): void {
  const { adminSignedIn, requireSection } = guards(deps);
  const common = { tag: 'Admin: dashboards', security: 'admin', method: 'get' } as const;

  api.route({
    ...common,
    path: '/v1/admin/now',
    summary:
      'The figures of this moment, what needs a person record by record, and the orders that moved last',
    use: requireSection('overview'),
    response: adminNow,
    handler: async (_input, req) => {
      const mine = (section: AdminSection) => can(req, section);
      // Whoever studies growth sees totals, though not the records behind them.
      const totals = can(req, 'growth');
      const [figures, problems, moving, ended] = await Promise.all([
        figuresNow((section) => totals || mine(section)),
        problemsNow(),
        mine('orders')
          ? Order.find({ review: false, status: { $in: OPEN } })
              .sort({ updatedAt: -1 })
              .limit(20)
          : null,
        mine('orders')
          ? Order.find({
              review: false,
              status: { $nin: OPEN },
              updatedAt: { $gte: new Date(Date.now() - DAY) },
            })
              .sort({ updatedAt: -1 })
              .limit(10)
          : null,
      ]);
      const latest =
        moving &&
        ended &&
        [...moving, ...ended].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 20);
      const rows = latest && (await orderRows(latest));
      return {
        at: new Date().toISOString(),
        figures,
        problems: problems.filter((p) => mine(p.section)),
        orders:
          rows?.map((r, i) => ({
            id: r.id,
            number: r.number,
            business: r.business,
            rider: r.rider,
            status: r.status,
            changedAt: latest![i]!.updatedAt.toISOString(),
          })) ?? null,
      };
    },
  });

  api.route({
    ...common,
    path: '/v1/admin/riders/:id/now',
    summary: 'What one rider is doing, did last and has earned. Their phone number is masked.',
    use: requireSection('riders'),
    params: z.object({ id: objectId }),
    response: adminRiderNow,
    handler: ({ params }) => riderNow(params.id),
  });

  api.route({
    ...common,
    path: '/v1/admin/boards/finance',
    summary: 'KIOSK’s own money, what was collected and sent, and what belongs to others. From the ledger.',
    use: requireSection('finance'),
    response: adminFinanceNow,
    handler: () => financeNow(),
  });
  api.route({
    ...common,
    path: '/v1/admin/boards/businesses',
    summary: 'Shops open now, late orders, the best sellers, and who cancels or gets complaints',
    use: adminSignedIn,
    query: boardQuery,
    response: adminBusinessBoard,
    handler: async ({ query }, req) => {
      if (!can(req, 'growth')) await checkSection(req, 'businesses');
      const board = await businessBoard(query.days);
      return can(req, 'businesses') ? board : { ...board, late: [], cancels: [], complaints: [] };
    },
  });
  api.route({
    ...common,
    path: '/v1/admin/boards/riders',
    summary: 'Riders at work, late and failed deliveries, pay, and how each rider is doing',
    use: adminSignedIn,
    query: boardQuery,
    response: adminRiderBoard,
    handler: async ({ query }, req) => {
      if (!can(req, 'growth')) await checkSection(req, 'riders');
      const board = await riderBoard(query.days);
      // Whoever studies growth gets the totals. Riders by name are for those who work with them.
      return can(req, 'riders') ? board : { ...board, late: [], riders: [] };
    },
  });
  api.route({
    ...common,
    path: '/v1/admin/boards/customers',
    summary: 'Who joins, orders, comes back, complains and cancels. Totals only.',
    use: adminSignedIn,
    query: boardQuery,
    response: adminCustomerBoard,
    handler: async ({ query }, req) => {
      if (!can(req, 'growth')) await checkSection(req, 'customers');
      return customerBoard(query.days);
    },
  });
  api.route({
    ...common,
    path: '/v1/admin/boards/sales',
    summary: 'Sales by day, category, payment and neighbourhood. Totals only.',
    use: requireSection('growth'),
    query: boardQuery,
    response: adminSalesBoard,
    handler: ({ query }) => salesBoard(query.days),
  });

  api.route({
    ...common,
    path: '/v1/admin/security',
    summary: 'Refused sign-ins, staff who are locked or signed in, and what staff tried and weren’t allowed',
    use: requireSection('audit'),
    response: adminSecurity,
    handler: async () => {
      const days = 7;
      const since = { $gte: new Date(Date.now() - days * DAY) };
      const now = new Date();
      const [kinds, reasons, denied, places, staff, sessions] = await Promise.all([
        SignInEvent.totals<{ kind: string; count: number }>(
          { kind: sql`${t.signInEvents.kind}`, count: sql`count(*)` },
          { at: since },
          sql`group by 1`,
        ),
        SignInEvent.totals<{ reason: string; count: number }>(
          { reason: sql`coalesce(${t.signInEvents.reason}, 'No reason kept')`, count: sql`count(*)` },
          { at: since, kind: 'refused' },
          sql`group by 1 order by 2 desc limit 10`,
        ),
        AuditLog.find({ outcome: { $ne: 'ok' }, at: since })
          .sort({ at: -1 })
          .limit(30),
        AuditLog.find({ action: NEW_PLACE, at: since }).sort({ at: -1 }).limit(20),
        AdminUser.find({}).sort({ name: 1 }),
        AdminSession.totals<{ id: string; n: number }>(
          { id: sql`${t.adminSessions.adminUserId}`, n: sql`count(*)` },
          { expiresAt: { $gt: now } },
          sql`group by 1`,
        ),
      ]);
      const kind = (key: string) => kinds.find((k) => k.kind === key)?.count ?? 0;
      return {
        days,
        signIns: {
          sent: kind('sent'),
          verified: kind('verified'),
          wrong: kind('wrong_code'),
          refused: kind('refused'),
        },
        reasons,
        denied: denied.map((a) => ({
          at: a.at.toISOString(),
          actor: a.actor,
          action: a.action,
          target: a.target,
          outcome: a.outcome,
        })),
        newPlaces: places.map((a) => ({ at: a.at.toISOString(), actor: a.actor })),
        staff: staff.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          active: u.active,
          sessions: sessions.find((s) => s.id === u.id)?.n ?? 0,
          lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil.toISOString() : null,
          wrongTries: u.failedAttempts,
          settingUp: Boolean(u.setUpUntil),
        })),
        code: !deps.env.ADMIN_SKIP_CODE,
      };
    },
  });
}
