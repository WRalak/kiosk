import { here, type CountryCode, type Subject } from '@kiosk/shared-types';
import { formatMoney, maskPhone } from '@kiosk/utilities';
import {
  adminFeed,
  adminGrowth,
  adminPulse,
  growthQuery,
  objectId,
  okResponse,
  pinsBody,
  searchQuery,
  searchResponse,
  type AdminPulse,
} from '@kiosk/validation';
import type { z } from 'zod';
import type { Deps } from '../app';
import { Application } from '../models/registration';
import { SENT, WAITING } from '../services/registration-view';
import { countryNow } from '../country';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import { AdminUser, AuditLog } from '../models/admin';
import { Case } from '../models/care';
import { Payout } from '../models/finance';
import { Account, RoleGrant, SignInEvent } from '../models/identity';
import { Business, Order, Product, Rider } from '../models/marketplace';
import { Incident } from '../models/ops';
import { Payment, Refund, Ticket } from '../models/payments';
import { openCountries } from '../services/countries';
import { NEW_PLACE } from '../services/admin-auth';
import { REAL } from '../services/finance';
import { growthOf, ordersByHour, pulseMetrics, recordsBehind } from '../services/insights';
import { marginNow } from '../services/margin';
import { UNMATCHED } from '../services/payouts';
import { act, can, like, phoneLike, ticketsOf } from './console';

const DAY = 86_400_000;

/** What is going on: Pulse, the live feed, search across every record, and growth. */
export function consoleInsightRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: insight', security: 'admin' } as const;

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/overview',
    summary: 'Pulse: today against other days, what is wrong, and what needs a person',
    use: requireSection('overview'),
    response: adminPulse,
    handler: async (_input, req) => {
      const now = new Date();
      const late = { $lt: new Date(now.getTime() - DAY) };
      const [
        metrics,
        byHour,
        incidents,
        unmatched,
        refunds,
        payouts,
        tickets,
        margins,
        lateApprovals,
        signIns,
        newPlaces,
      ] = await Promise.all([
        pulseMetrics(now),
        ordersByHour(now),
        Incident.find({ open: true }).sort({ level: 1, openedAt: 1 }),
        Payment.find(UNMATCHED).select('amount'),
        Refund.find({ status: 'requested' }).select('amount'),
        Payout.count({ status: { $in: ['failed', 'unknown'] } }),
        Ticket.count({ status: 'open' }),
        marginNow(),
        Application.count({ ...WAITING, submittedAt: late }),
        SignInEvent.count({ kind: 'refused', at: { $gte: late.$lt } }),
        AuditLog.count({ action: NEW_PLACE, at: { $gte: late.$lt } }),
      ]);
      const sum = (rows: { amount: number }[]) => rows.reduce((n, r) => n + r.amount, 0);
      const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
      const attention: AdminPulse['attention'] = [
        ...(unmatched.length
          ? [
              {
                title: many(unmatched.length, 'unmatched M-Pesa payment'),
                detail: `${formatMoney(sum(unmatched))} waiting for a match`,
                section: 'transactions' as const,
              },
            ]
          : []),
        ...(payouts
          ? [
              {
                title: many(payouts, 'payout needs a person', 'payouts need a person'),
                detail: 'They failed, or Safaricom didn’t confirm them',
                section: 'payouts' as const,
              },
            ]
          : []),
        ...(lateApprovals
          ? [
              {
                title: many(lateApprovals, 'application over 24 h', 'applications over 24 h'),
                detail: 'Businesses and riders waiting to start',
                section: 'approvals' as const,
              },
            ]
          : []),
        ...(refunds.length
          ? [
              {
                title: many(refunds.length, 'refund to decide', 'refunds to decide'),
                detail: `${formatMoney(sum(refunds))} in total`,
                section: 'refunds' as const,
              },
            ]
          : []),
        ...(tickets
          ? [
              {
                title: many(tickets, 'open support ticket'),
                detail: 'Oldest first',
                section: 'support' as const,
              },
            ]
          : []),
        ...(margins.refused.length
          ? [
              {
                title: 'Some deliveries are being refused',
                detail: `They cost more than they earn and no subsidy covers them: ${margins.refused.join('; ')}`,
                section: 'zones' as const,
              },
            ]
          : []),
        ...(margins.subsidy.on && margins.subsidy.used >= margins.subsidy.budget * 0.8
          ? [
              {
                title: 'Delivery subsidy nearly used up',
                detail: `${formatMoney(margins.subsidy.used)} of ${margins.subsidy.budget.toLocaleString('en-KE')} for this ${margins.subsidy.period}`,
                section: 'finance' as const,
              },
            ]
          : []),
        ...(signIns
          ? [
              {
                title: many(signIns, 'suspicious sign-in refused', 'suspicious sign-ins refused'),
                detail: 'In the last 24 hours. The audit log says why.',
                section: 'audit' as const,
              },
            ]
          : []),
        ...(newPlaces
          ? [
              {
                title: many(
                  newPlaces,
                  'staff sign-in from a new address',
                  'staff sign-ins from new addresses',
                ),
                detail: 'In the last 24 hours. Ask the person whether it was them.',
                section: 'audit' as const,
              },
            ]
          : []),
      ].filter((a) => can(req, a.section));

      // Whoever studies growth sees totals, though not the records behind them.
      const totals = can(req, 'growth');
      return {
        at: now.toISOString(),
        utcOffset: here().utcOffset,
        pins: adminOf(req).user.pins,
        metrics: metrics.filter((m) => m.section === 'overview' || totals || can(req, m.section)),
        byHour,
        alerts: await Promise.all(
          incidents
            .filter((i) => can(req, i.section))
            .map(async (i) => ({
              level: i.level,
              title: i.title,
              detail: i.detail,
              section: i.section,
              records: await recordsBehind(i.key, now),
              since: i.openedAt.toISOString(),
            })),
        ),
        attention,
      };
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/admin/me/pins',
    summary: 'The figures this person keeps at the top of Pulse',
    use: requireSection('overview', 'view'),
    body: pinsBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { user } = adminOf(req);
      await act(
        req,
        'Changed the figures at the top of their Pulse',
        user.email,
        (session) =>
          AdminUser.updateOne({ id: user.id }, { $set: { pins: [...new Set(body.keys)] } }, { session }),
        { subject: ['staff', user.id] },
      );
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/feed',
    summary: 'The latest things that happened, newest first. No customer’s name is in it.',
    use: requireSection('overview'),
    response: adminFeed,
    handler: async (_input, req) => {
      const since = { $gte: new Date(Date.now() - DAY) };
      const recent = { createdAt: -1 } as const;
      const see = <T>(allowed: boolean, work: () => PromiseLike<T[]>) => (allowed ? work() : []);
      const orders = can(req, 'orders');
      const [placed, ended, payments, grants, tickets, refunds, cases, payouts] = await Promise.all([
        see(orders, () => Order.find({ review: false, createdAt: since }).sort(recent).limit(20)),
        see(orders, () =>
          Order.find({
            review: false,
            status: { $in: ['delivered', 'cancelled', 'rejected'] },
            updatedAt: since,
          })
            .sort({ updatedAt: -1 })
            .limit(20),
        ),
        see(can(req, 'transactions') || orders, () =>
          Payment.find({ ...REAL, status: { $ne: 'pending' }, updatedAt: since })
            .sort({ updatedAt: -1 })
            .limit(20),
        ),
        see(can(req, 'approvals') || can(req, 'riders'), () =>
          Application.find({
            ...SENT,
            role: {
              $in: [
                ...(can(req, 'approvals') ? (['business'] as const) : []),
                ...(can(req, 'riders') ? (['rider'] as const) : []),
              ],
            },
            submittedAt: since,
          })
            .sort({ submittedAt: -1 })
            .limit(10),
        ),
        see(can(req, 'support'), () =>
          Ticket.find({ createdAt: since, ...ticketsOf(req) })
            .sort(recent)
            .limit(10),
        ),
        see(can(req, 'refunds'), () => Refund.find({ createdAt: since }).sort(recent).limit(10)),
        see(can(req, 'safety'), () => Case.find({ createdAt: since }).sort(recent).limit(10)),
        see(can(req, 'payouts'), () =>
          Payout.find({ status: { $in: ['paid', 'failed', 'unknown'] }, updatedAt: since })
            .sort({ updatedAt: -1 })
            .limit(10),
        ),
      ]);
      const shops = await Business.find({
        id: { $in: [...placed.map((o) => o.businessId), ...grants.flatMap((g) => g.businessId ?? [])] },
      }).select('name');
      const shop = (shopId: string | undefined) => shops.find((b) => b.id === shopId)?.name ?? 'A business';
      type Event = z.input<typeof adminFeed>['events'][number] & { kind: Subject };
      const line = (at: Date, kind: Subject, id: string, text: string, detail: string): Event => ({
        at: at.toISOString(),
        kind,
        id,
        text,
        detail,
      });
      return {
        events: [
          ...placed.map((o) =>
            line(
              o.createdAt,
              'order',
              o.id,
              `Order ${o.number} placed`,
              `${shop(o.businessId)} · ${formatMoney(o.total)}`,
            ),
          ),
          ...ended.map((o) =>
            line(
              o.updatedAt,
              'order',
              o.id,
              `Order ${o.number} ${o.status}`,
              o.failReason ? `Not handed over: ${o.failReason.replaceAll('_', ' ')}` : (o.closeReason ?? ''),
            ),
          ),
          ...payments.map((p) =>
            line(
              p.updatedAt,
              p.orderId && orders ? 'order' : 'payment',
              p.orderId && orders ? p.orderId : p.id,
              `Payment ${p.status}`,
              formatMoney(p.amount),
            ),
          ),
          ...grants.map((g) =>
            line(
              g.submittedAt ?? g.createdAt,
              g.role === 'business' ? 'business' : 'rider',
              g.businessId ?? g.riderId ?? g.id,
              g.role === 'business' ? `${shop(g.businessId)} applied` : 'A rider applied',
              'Waiting for a check',
            ),
          ),
          ...tickets.map((x) =>
            line(
              x.createdAt,
              'ticket',
              x.id,
              x.kind === 'safety'
                ? 'A rider asked for help'
                : x.kind === 'dispute'
                  ? 'Dispute opened'
                  : 'Ticket opened',
              `From a ${x.role}`,
            ),
          ),
          ...refunds.map((r) => line(r.createdAt, 'refund', r.id, 'Refund asked for', formatMoney(r.amount))),
          ...cases.map((c) => line(c.createdAt, 'case', c.id, `${c.number} opened`, c.title)),
          ...payouts.map((p) =>
            line(
              p.updatedAt,
              'payout',
              p.id,
              `Payout ${p.status}`,
              `${formatMoney(p.net)} to a ${p.payeeType}`,
            ),
          ),
        ]
          .sort((a, b) => b.at.localeCompare(a.at))
          .slice(0, 25),
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/search',
    summary: 'Find a person, business, rider, order or payment by name, number, reference or id',
    use: adminSignedIn,
    query: searchQuery,
    response: searchResponse,
    handler: async ({ query: { q } }, req) => {
      const isId = objectId.safeParse(q.toLowerCase()).success;
      const exact = q.toLowerCase();
      const digits = q.replace(/\D/g, '').length >= 4 && /^[\d\s+()-]+$/.test(q);
      const word = like(q);
      const ask = <T>(allowed: boolean, work: () => PromiseLike<T[]>) => (allowed ? work() : []);
      // Riders and owners are found through their accounts, whoever is allowed to open those.
      const seesPeople = can(req, 'customers') || can(req, 'riders') || can(req, 'businesses');
      const people = await ask(seesPeople, () =>
        Account.find({
          deletion: { $exists: false },
          ...(isId
            ? { id: exact }
            : { $or: [{ name: word }, { email: word }, ...(digits ? [{ phone: phoneLike(q) }] : [])] }),
        })
          .sort({ createdAt: -1 })
          .limit(50),
      );
      const accountIds = people.map((p) => p.id);
      const owned = can(req, 'businesses')
        ? await RoleGrant.find({ accountId: { $in: accountIds }, role: 'business' })
        : [];
      const [orders, shops, riders, payments, cases, products] = await Promise.all([
        ask(can(req, 'orders'), () =>
          Order.find(isId ? { id: exact } : { number: word })
            .sort({ createdAt: -1 })
            .limit(8),
        ),
        ask(can(req, 'businesses'), () =>
          Business.find(
            isId
              ? { id: exact }
              : {
                  $or: [
                    { name: word },
                    { id: { $in: owned.flatMap((g) => g.businessId ?? []) } },
                    ...(digits ? [{ phone: phoneLike(q) }, { till: word }] : []),
                  ],
                },
          ).limit(8),
        ),
        ask(can(req, 'riders'), () =>
          Rider.find(
            isId ? { id: exact } : { $or: [{ accountId: { $in: accountIds } }, { plate: word }] },
          ).limit(8),
        ),
        ask(can(req, 'transactions'), () =>
          Payment.find(isId ? { id: exact } : { $or: [{ mpesaReceipt: word }, { checkoutRequestId: q }] })
            .sort({ createdAt: -1 })
            .limit(8),
        ),
        ask(can(req, 'safety'), () =>
          Case.find(isId ? { id: exact } : { $or: [{ number: word }, { title: word }] }).limit(5),
        ),
        ask(can(req, 'products'), () => Product.find(isId ? { id: exact } : { name: word }).limit(5)),
      ]);
      const riderPeople = await Account.find({ id: { $in: riders.map((r) => r.accountId) } });
      return {
        results: [
          ...orders.map((o) => ({
            kind: 'order' as const,
            id: o.id,
            title: o.number,
            detail: `${formatMoney(o.total)} · ${o.address?.estate ?? 'Pickup'}`,
            status: o.status,
          })),
          ...shops.map((b) => ({
            kind: 'business' as const,
            id: b.id,
            title: b.name,
            detail: `${b.category.replaceAll('_', ' ')} · ${b.estate}`,
            status: b.status,
          })),
          ...riders.map((r) => {
            const person = riderPeople.find((p) => p.id === r.accountId);
            return {
              kind: 'rider' as const,
              id: r.id,
              title: person?.name || 'No name',
              detail: [maskPhone(person?.phone), r.vehicle, r.plate].filter(Boolean).join(' · '),
              status: r.suspended ? 'suspended' : r.status,
            };
          }),
          ...(can(req, 'customers')
            ? people.slice(0, 8).map((p) => ({
                kind: 'customer' as const,
                id: p.id,
                title: p.name || 'No name',
                detail: maskPhone(p.phone),
                status: p.limits.length ? 'restricted' : null,
              }))
            : []),
          ...payments.map((p) => ({
            kind: 'payment' as const,
            id: p.id,
            title: p.mpesaReceipt ?? p.checkoutRequestId,
            detail: `${formatMoney(p.amount)} · ${p.method}`,
            status: p.status,
          })),
          ...cases.map((c) => ({
            kind: 'case' as const,
            id: c.id,
            title: `${c.number} ${c.title}`,
            detail: c.kind.replaceAll('_', ' '),
            status: c.status,
          })),
          ...products.map((p) => ({
            kind: 'product' as const,
            id: p.id,
            title: p.name,
            detail: formatMoney(p.price),
            status: p.blocked ? 'hidden' : null,
          })),
        ],
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/growth',
    summary: 'Who joins, who orders, who stays and what it costs, with what each figure means',
    use: requireSection('growth'),
    query: growthQuery,
    response: adminGrowth,
    handler: async ({ query }, req) => {
      const { user } = adminOf(req);
      const mine = (await openCountries()).filter(
        (c: CountryCode) => user.role === 'super_admin' || user.countries.includes(c),
      );
      return growthOf(query.weeks, mine.length ? mine : [countryNow()]);
    },
  });
}
