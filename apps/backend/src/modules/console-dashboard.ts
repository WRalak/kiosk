import { DASHBOARD, TICKETS_OF, widgetsOf, type AdminRole, type AdminSection } from '@kiosk/shared-types';
import {
  adminBusinessIssues,
  adminCash,
  adminCommunications,
  adminDashboard,
  adminDispatch,
  adminSegments,
  assignBody,
  dashboardQuery,
  layoutBody,
  objectId,
  okResponse,
  pageQuery,
  recommendRefundBody,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { addUp, rows } from '../database/model';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import * as t from '../models';
import { AdminUser, Approval, AuditLog } from '../models/admin';
import { Case, Contact } from '../models/care';
import { LedgerEntry } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Ticket } from '../models/payments';
import { configAt } from '../services/config';
import { dayStart, REAL } from '../services/finance';
import { oneJobEach, openJobs, takeJob } from '../services/jobs';
import { balance } from '../services/ledger';
import { orderChanged } from '../services/events';
import { notify } from '../services/notify';
import { askRefund } from '../services/settle';
import { dashboardOf } from '../services/permissions';
import { figuresFor, HAS_ISSUE } from '../services/widgets';
import { act, can, like, needPower, PAGE, paging, whyNot } from './console';

const DAY = 86_400_000;
/** The tickets a role works with. Rider operations sees riders' and nobody else's. */
export const ticketsOf = (req: Request) => {
  const only = TICKETS_OF[adminOf(req).user.role as AdminRole];
  return only ? { role: only } : {};
};

/** The dashboard each person opens after signing in, and the pages only some dashboards need. */
export function consoleDashboardRoutes(api: Api, deps: Deps): void {
  const { adminSignedIn, requireSection } = guards(deps);
  const common = { tag: 'Admin: dashboards', security: 'admin' } as const;
  const id = z.object({ id: objectId });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/dashboard',
    summary:
      'The dashboard of the role of whoever asks. Which one it is, and every figure on it, is decided here and can’t be asked for',
    use: adminSignedIn,
    query: dashboardQuery,
    response: adminDashboard,
    handler: async ({ query }, req) => {
      const { user, access } = adminOf(req);
      const now = new Date();
      const dashboard = await dashboardOf(user.role);
      const spec = DASHBOARD[dashboard];
      const days = query.days ?? spec.days;
      const everyone = can(req, 'audit');
      const kinds = [
        ...(can(req, 'support') ? (['support', 'safety'] as const) : []),
        ...(can(req, 'disputes') ? (['dispute'] as const) : []),
      ];
      const [figures, tickets, cases, waiting, activity] = await Promise.all([
        figuresFor({ deps, now, days, tickets: ticketsOf(req) }, dashboard, access, user.layout ?? undefined),
        kinds.length
          ? Ticket.find({ status: 'open', ownerId: user.id, kind: { $in: kinds }, ...ticketsOf(req) })
              .sort({ createdAt: 1 })
              .limit(8)
          : [],
        can(req, 'safety')
          ? Case.find({ ownerId: user.id, status: { $ne: 'closed' } })
              .sort({ createdAt: 1 })
              .limit(8)
          : [],
        Approval.find({ status: 'waiting', expiresAt: { $gt: now } })
          .sort({ createdAt: 1 })
          .limit(50),
        AuditLog.find({ outcome: 'ok', ...(!everyone && { actorId: user.id }) })
          .sort({ at: -1 })
          .limit(8),
      ]);
      const mine = waiting.filter((a) => !whyNot(req, a)).slice(0, 8);
      const askers = await AdminUser.find({ id: { $in: mine.map((a) => a.askedBy) } }).select('name');
      return {
        at: now.toISOString(),
        days,
        dashboard,
        title: spec.title,
        note: spec.note,
        ...figures,
        tasks: [
          ...tickets.map((x) => ({
            kind: x.kind === 'dispute' ? ('disputes' as const) : ('support' as const),
            id: x.id,
            title: x.message.slice(0, 90),
            at: x.createdAt.toISOString(),
          })),
          ...cases.map((c) => ({
            kind: 'case' as const,
            id: c.id,
            title: `${c.number}: ${c.title}`,
            at: c.createdAt.toISOString(),
          })),
        ],
        approvals: mine.map((a) => ({
          id: a.id,
          title: a.title,
          by: askers.find((p) => p.id === a.askedBy)?.name ?? '',
          at: a.createdAt.toISOString(),
        })),
        activity: {
          everyone,
          rows: activity.map((a) => ({
            at: a.at.toISOString(),
            by: a.actor,
            action: a.action,
            target: a.target,
          })),
        },
      };
    },
  });

  api.route({
    ...common,
    method: 'put',
    path: '/v1/admin/dashboard',
    summary: 'Sort and hide figures on your own dashboard. It can’t add one your role doesn’t have',
    use: adminSignedIn,
    body: layoutBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      const { user } = adminOf(req);
      const allowed = widgetsOf(await dashboardOf(user.role));
      if ([...body.order, ...body.hidden].some((key) => !allowed.includes(key)))
        throw forbidden('That figure isn’t on your dashboard.');
      await act(
        req,
        'Arranged their dashboard',
        user.email,
        (session) =>
          AdminUser.updateOne(
            { id: user.id },
            { $set: { layout: { order: [...new Set(body.order)], hidden: [...new Set(body.hidden)] } } },
            { session },
          ),
        { subject: ['staff', user.id] },
      );
      return { ok: true as const };
    },
  });

  // ---- Dispatch ----
  const names = async (accountIds: string[]) => {
    const people = await Account.find({ id: { $in: accountIds } }).select('name');
    return (accountId: string) => people.find((p) => p.id === accountId)?.name || 'Rider';
  };
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/dispatch',
    summary: 'Jobs no rider has taken, and the free riders nearest to each',
    use: requireSection('riders'),
    response: adminDispatch,
    handler: async (_input, req) => {
      await needPower(req, 'dispatch');
      const open = await openJobs();
      const [shops, orders, nameOf, free] = await Promise.all([
        Business.find({ id: { $in: open.map((x) => x.job.businessId) } }).select('name'),
        Order.find({ id: { $in: open.flatMap((x) => x.job.drops.map((d) => d.orderId)) } }).select('number'),
        names([...new Set(open.flatMap((x) => x.riders.map((r) => r.rider.accountId)))]),
        Rider.count({ status: 'online', suspended: false }),
      ]);
      return {
        free,
        jobs: open.map(({ job, cash, riders }) => ({
          id: job.id,
          business: shops.find((b) => b.id === job.businessId)?.name ?? '',
          from: job.estate,
          to: job.drops.map((d) => d.estate),
          orders: job.drops.map((d) => ({
            id: d.orderId,
            number: orders.find((x) => x.id === d.orderId)?.number ?? '',
          })),
          since: job.createdAt.toISOString(),
          distanceKm: job.distanceKm,
          pays: job.earnings,
          cash,
          declinedBy: job.declinedBy.length,
          riders: riders.map(({ rider, km, fresh, cannot }) => ({
            id: rider.id,
            name: nameOf(rider.accountId),
            vehicle: rider.vehicle,
            km,
            fresh,
            cannot,
          })),
        })),
      };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/dispatch/:id/assign',
    summary: 'Give a waiting job to a rider who is online and free. They can still hand it back',
    use: requireSection('riders'),
    params: id,
    body: assignBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'dispatch');
      const rider = await Rider.findById(body.riderId);
      if (!rider) throw notFound('Rider not found.');
      if (rider.status !== 'online')
        throw new ApiError(409, 'NOT_FREE', 'This rider isn’t online and free any more. Choose another.');
      const name = (await names([rider.accountId]))(rider.accountId);
      const job = await oneJobEach(() =>
        act(
          req,
          `Gave a job to a rider: ${name}`,
          params.id,
          (session) => takeJob(rider, params.id, false, session),
          {
            subject: ['rider', rider.id],
            reason: body.reason,
            after: { jobId: params.id, riderId: rider.id },
          },
        ),
      );
      for (const drop of job.drops) orderChanged(deps, drop.orderId);
      deps.background(
        notify(
          deps,
          [rider.accountId],
          {
            title: 'KIOSK gave you a job',
            body: 'Open the app to see where to collect. If you can’t do it, hand it back there.',
            path: '/rider/jobs',
          },
          { to: 'rider', sms: true },
        ),
        'Rider notice',
      );
      return { ok: true as const };
    },
  });

  // ---- Refunds that support asks for ----
  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/orders/:id/recommend-refund',
    summary: 'Recommend a refund for a delivered order. Someone else, who may decide refunds, decides',
    status: 201,
    use: requireSection('orders', 'view'),
    params: id,
    body: recommendRefundBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const part: AdminSection = adminOf(req).access.manage.includes('disputes') ? 'disputes' : 'support';
      await checkSection(req, part, 'manage');
      const order = await Order.findById(params.id);
      if (!order) throw notFound('Order not found.');
      const ask = await askRefund(order, body.amount, body.reason, adminOf(req).user.id);
      await act(req, 'Recommended a refund', order.number, ask, {
        subject: ['order', order.id],
        reason: body.reason,
        after: { amount: body.amount },
      });
      return { ok: true as const };
    },
  });

  // ---- What was said to people ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/communications',
    summary: 'Every answer to a ticket and every call or message staff noted, newest first',
    use: requireSection('support'),
    query: pageQuery,
    response: adminCommunications,
    handler: async ({ query }, req) => {
      const { skip, limit } = paging(query.page);
      const e = t.ticketEvents;
      const x = t.tickets;
      const c = t.contacts;
      const only = Contact.where({
        ...(ticketsOf(req).role && { subjectKind: 'rider' as const }),
        ...(query.q && { note: like(query.q) }),
      });
      const all = sql`
        select ${e.at} as at, ${e.by} as by, 'Ticket reply' as how, ${x.accountId} as account, ${x.role} as kind,
          ${e.text} as text, ${x.kind} as ticket, ${x.id} as record
          from ${e} join ${x} on ${x.id} = ${e.ticketId}
          where ${e.kind} = 'reply' and ${Ticket.where({ ...ticketsOf(req) })}
            and ${query.q ? sql`${e.text} ilike ${`%${query.q.replace(/[%_\\]/g, '\\$&')}%`}` : sql`true`}
        union all
        select ${c.at}, ${c.by}, ${c.channel} || ', ' || replace(${c.outcome}, '_', ' '), ${c.accountId}, ${c.subjectKind},
          ${c.note}, null, ${c.subjectId}
          from ${c} where ${only}`;
      const [found, [total]] = await Promise.all([
        rows<{
          at: string;
          by: string;
          how: string;
          account: string;
          kind: 'customer' | 'business' | 'rider';
          text: string;
          ticket: string | null;
          record: string;
        }>(sql`select * from (${all}) l order by at desc limit ${limit} offset ${skip}`),
        rows<{ n: number }>(sql`select count(*)::int as n from (${all}) l`),
      ]);
      const nameOf = await names(found.map((f) => f.account));
      const page = { customer: '/customers', business: '/businesses', rider: '/riders' };
      const part = { customer: 'customers', business: 'businesses', rider: 'riders' } as const;
      return {
        rows: found.map((f) => ({
          at: new Date(f.at).toISOString(),
          by: f.by,
          how: f.how.charAt(0).toUpperCase() + f.how.slice(1),
          who: nameOf(f.account).replace(/^Rider$/, 'No name'),
          kind: f.kind,
          text: f.text,
          path: f.ticket
            ? f.ticket !== 'dispute'
              ? `/support/${f.record}`
              : can(req, 'disputes')
                ? `/disputes/${f.record}`
                : null
            : can(req, part[f.kind])
              ? `${page[f.kind]}/${f.record}`
              : null,
        })),
        total: total!.n,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });

  // ---- Groups of customers ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/segments',
    summary:
      'How many customers are new, active, quiet or haven’t ordered, and how many agreed to offers. Never who',
    use: requireSection('messaging'),
    response: adminSegments,
    handler: async () => {
      const now = new Date();
      const a = t.accounts;
      const o = t.orders;
      const ago = (days: number) => new Date(now.getTime() - days * DAY);
      const agreed = sql`coalesce((select ${t.consents.given} from ${t.consents} where ${t.consents.accountId} = ${a.id}
        and ${t.consents.kind} = 'marketing' order by ${t.consents.at} desc, ${t.consents.id} desc limit 1), false)`;
      const [groups, estates] = await Promise.all([
        rows<Record<string, number>>(sql`
          select count(*)::int as every, (count(*) filter (where agreed))::int as every_yes,
            (count(*) filter (where joined >= ${ago(30)}))::int as fresh,
            (count(*) filter (where joined >= ${ago(30)} and agreed))::int as fresh_yes,
            (count(*) filter (where last >= ${ago(30)}))::int as active,
            (count(*) filter (where last >= ${ago(30)} and agreed))::int as active_yes,
            (count(*) filter (where month > 1))::int as repeat,
            (count(*) filter (where month > 1 and agreed))::int as repeat_yes,
            (count(*) filter (where last < ${ago(60)}))::int as quiet,
            (count(*) filter (where last < ${ago(60)} and agreed))::int as quiet_yes,
            (count(*) filter (where last is null))::int as never,
            (count(*) filter (where last is null and agreed))::int as never_yes
          from (select ${a.createdAt} as joined, ${agreed} as agreed,
              (select max(${o.createdAt}) from ${o} where ${o.customerId} = ${a.id} and not ${o.review}) as last,
              (select count(*) from ${o} where ${o.customerId} = ${a.id} and not ${o.review} and ${o.createdAt} >= ${ago(30)}) as month
            from ${a} where ${Account.where({ deletion: { $exists: false } })}) x`),
        rows<{ estate: string; people: number }>(sql`
          select ${o['address.estate']} as estate, count(distinct ${o.customerId})::int as people from ${o}
          where ${Order.where({ review: { $ne: true }, 'address.estate': { $exists: true }, createdAt: { $gte: ago(90) } })}
          group by 1 order by 2 desc limit 30`),
      ]);
      const g = groups[0]!;
      return {
        segments: (
          [
            ['every', 'Everyone', 'Open customer accounts'],
            ['fresh', 'New', 'Joined in the last 30 days'],
            ['active', 'Active', 'Ordered in the last 30 days'],
            ['repeat', 'Regulars', 'Ordered more than once in the last 30 days'],
            ['quiet', 'Quiet', 'Ordered before, and not in the last 60 days'],
            ['never', 'Never ordered', 'Joined and hasn’t ordered yet'],
          ] as const
        ).map(([key, label, note]) => ({ key, label, note, people: g[key]!, agreed: g[`${key}_yes`]! })),
        // A handful of people in one place could be told apart.
        estates: estates.filter((e) => e.people >= 5),
      };
    },
  });

  // ---- Cash ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/finance/cash',
    summary: 'Cash riders hold, against the ledger, and what was handed in lately',
    use: requireSection('finance'),
    response: adminCash,
    handler: async () => {
      const month = { ...REAL, at: { $gte: dayStart(29) } };
      const sum = async (match: object) => {
        const [row] = await LedgerEntry.totals<{ n: number }>(
          { n: addUp(t.ledgerEntries.amount) },
          { ...month, ...match },
        );
        return Number(row!.n);
      };
      const [riders, books, collected, handedIn, recent, last, { cashLimit }] = await Promise.all([
        Rider.find({ cashInHand: { $gt: 0 } })
          .sort({ cashInHand: -1 })
          .limit(100),
        balance('rider_cash', REAL),
        sum({ type: 'customer_payment', debit: 'rider_cash' }),
        sum({ type: 'cash_handed_in' }),
        LedgerEntry.find({ ...REAL, type: 'cash_handed_in' })
          .sort({ at: -1 })
          .limit(25),
        LedgerEntry.totals<{ id: string; at: string }>(
          { id: sql`${t.ledgerEntries.riderId}`, at: sql`max(${t.ledgerEntries.at})` },
          { ...REAL, type: 'cash_handed_in', riderId: { $exists: true } },
          sql`group by 1`,
        ),
        configAt('riderPay'),
      ]);
      const others = await Rider.find({ id: { $in: recent.flatMap((e) => e.riderId ?? []) } });
      const nameOf = await names([...riders, ...others].map((r) => r.accountId));
      const [all] = await Rider.totals<{ n: number }>({ n: addUp(t.riders.cashInHand) }, {});
      return {
        held: Number(all!.n),
        books,
        collected,
        handedIn,
        riders: riders.map((r) => {
          const at = last.find((x) => x.id === r.id)?.at;
          return {
            id: r.id,
            name: nameOf(r.accountId),
            cash: r.cashInHand,
            lastHandedIn: at ? new Date(at).toISOString() : null,
            overLimit: Boolean(cashLimit && r.cashInHand >= cashLimit),
          };
        }),
        recent: recent.map((e) => {
          const rider = others.find((r) => r.id === e.riderId);
          return {
            at: e.at.toISOString(),
            rider: rider ? nameOf(rider.accountId) : '',
            amount: e.amount,
            by: e.actor,
            note: e.reference,
          };
        }),
      };
    },
  });

  // ---- Businesses with something open ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/business-issues',
    summary: 'Businesses with an open ticket, a dispute about an order, or a case',
    use: requireSection('businesses'),
    query: pageQuery,
    response: adminBusinessIssues,
    handler: async ({ query }) => {
      const b = t.businesses;
      const x = t.tickets;
      const match = { review: false, $sql: HAS_ISSUE, ...(query.q && { name: like(query.q) }) };
      const { skip, limit } = paging(query.page);
      const own = sql`from ${x} join ${t.staff} on ${t.staff.accountId} = ${x.accountId}
        where ${t.staff.businessId} = ${b.id} and ${x.role} = 'business' and ${x.status} = 'open'`;
      const about = sql`from ${x} join ${t.orders} on ${t.orders.id} = ${x.orderId}
        where ${t.orders.businessId} = ${b.id} and ${x.kind} = 'dispute' and ${x.status} = 'open'`;
      const cases = sql`from ${t.cases} where ${t.cases.subjectKind} = 'business' and ${t.cases.subjectId} = ${b.id} and ${t.cases.status} <> 'closed'`;
      const [found, total] = await Promise.all([
        Business.totals<{
          id: string;
          name: string;
          status: string;
          tickets: number;
          disputes: number;
          cases: number;
          since: string;
        }>(
          {
            id: sql`${b.id}`,
            name: sql`${b.name}`,
            status: sql`${b.status}`,
            tickets: sql`(select count(distinct ${x.id}) ${own})`,
            disputes: sql`(select count(*) ${about})`,
            cases: sql`(select count(*) ${cases})`,
            since: sql`least((select min(${x.createdAt}) ${own}), (select min(${x.createdAt}) ${about}), (select min(${t.cases.createdAt}) ${cases}))`,
          },
          match,
          sql`order by 7 limit ${limit} offset ${skip}`,
        ),
        Business.count(match),
      ]);
      return {
        rows: found.map((f) => ({ ...f, since: new Date(f.since).toISOString() })),
        total,
        page: query.page,
        pageSize: PAGE,
      };
    },
  });
}
