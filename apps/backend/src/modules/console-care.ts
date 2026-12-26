import { here, type CountryCode, COUNTRIES, type Subject } from '@kiosk/shared-types';
import { maskEmail, maskPhone } from '@kiosk/utilities';
import {
  adminBusinessRecord,
  adminCase,
  adminRiderRecord,
  featureBody,
  adminCases,
  adminCustomer,
  adminSupportTimes,
  adminTicket,
  adminTickets,
  caseActBody,
  caseBody,
  limitsBody,
  madeResponse,
  objectId,
  okResponse,
  pageQuery,
  reasonBody,
  ticketBody,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import type { Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import * as t from '../models';
import { AdminUser } from '../models/admin';
import { Case, CaseEvent, Consent, TicketEvent, type CaseDoc } from '../models/care';
import { Address } from '../models/commerce';
import { CreditMove, LedgerEntry, Payout, Referral } from '../models/finance';
import { Account, RoleGrant, Session } from '../models/identity';
import { Job } from '../models/delivery';
import { RiderShift } from '../models/ops';
import { Business, Order, Product, Rider, Staff } from '../models/marketplace';
import { Payment, Refund, Ticket, type TicketDoc } from '../models/payments';
import { endSessions } from '../services/accounts';
import { nextCaseNumber, openCase } from '../services/cases';
import { newReference } from '../services/crypto';
import { tellThem } from '../services/disputes';
import { dayStart } from '../services/finance';
import { signalsNow } from '../services/insights';
import { notify } from '../services/notify';
import { storyOf } from '../services/story';
import { pointsOf } from '../services/rewards';
import { act, can, like, needPower, PAGE, paging, phoneLike, record, ticketsOf } from './console';

/** Everyone who can be given work that needs this section. */
const helpers = async () =>
  (await AdminUser.find({ active: true }).sort({ name: 1 })).map((u) => ({ id: u.id, name: u.name }));
const iso = (d: Date | undefined) => d?.toISOString() ?? null;

/** Support, disputes, safety cases and one customer's whole story. */
export function consoleCareRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const common = { tag: 'Admin: people', security: 'admin' } as const;
  const id = z.object({ id: objectId });

  // ---- Support and disputes: the same tickets, split by kind ----
  for (const section of ['support', 'disputes'] as const) {
    const kinds: TicketDoc['kind'][] = section === 'support' ? ['support', 'safety'] : ['dispute', 'appeal'];
    const mine = (req: Request) => ({ kind: { $in: kinds }, ...ticketsOf(req) });
    const tickets = { ...common, use: requireSection(section) } as const;
    api.route({
      ...tickets,
      method: 'get',
      path: `/v1/admin/${section}`,
      summary: section === 'support' ? 'Tickets from the app' : 'Cases where people disagree',
      query: pageQuery,
      response: adminTickets,
      handler: async ({ query }, req) => {
        const people = query.q
          ? await Account.find({ $or: [{ name: like(query.q) }, { phone: phoneLike(query.q) }] })
              .limit(200)
              .distinct('id')
          : [];
        const { user } = adminOf(req);
        const all = mine(req);
        const views: Record<string, object> = {
          open: { status: 'open' },
          mine: { status: 'open', ownerId: user.id },
          unassigned: { status: 'open', ownerId: { $exists: false } },
          pending: { status: 'open', stage: 'pending' },
          escalated: { status: 'open', stage: 'escalated' },
          urgent: { status: 'open', priority: { $in: ['urgent', 'high'] } },
          unanswered: { status: 'open', firstReplyAt: { $exists: false } },
          business: { status: 'open', role: 'business' },
          rider: { status: 'open', role: 'rider' },
          customer: { status: 'open', role: 'customer' },
          appeals: { status: 'open', kind: 'appeal' },
          delivery: { status: 'open', topic: 'delivery' },
          refund: { status: 'open', topic: 'refund' },
          resolved: { status: 'resolved' },
        };
        const match = {
          ...all,
          ...views[query.view],
          ...(query.q && {
            $or: [{ message: like(query.q) }, { reference: like(query.q) }, { accountId: { $in: people } }],
          }),
        };
        const { skip, limit } = paging(query.page);
        const [found, total, open, resolvedToday] = await Promise.all([
          Ticket.find(match)
            // Longest wait first among those still open.
            .sort(views[query.view] && query.view !== 'resolved' ? { createdAt: 1 } : { createdAt: -1 })
            .skip(skip)
            .limit(limit),
          Ticket.count(match),
          Ticket.count({ ...all, status: 'open' }),
          Ticket.count({ ...all, status: 'resolved', updatedAt: { $gte: dayStart() } }),
        ]);
        const [accounts, orders] = await Promise.all([
          Account.find({ id: { $in: found.map((x) => x.accountId) } }),
          Order.find({ id: { $in: found.flatMap((x) => x.orderId ?? []) } }).select('number'),
        ]);
        return {
          rows: found.map((x) => {
            const from = accounts.find((a) => a.id === x.accountId);
            return {
              id: x.id,
              from: from?.name || (from && !from.deletion ? 'No name' : 'Deleted account'),
              phone: from && !from.deletion ? maskPhone(from.phone) : '',
              role: x.role,
              message: x.message,
              kind: x.kind,
              reference: x.reference ?? null,
              category: x.category ?? null,
              decision: x.decision ?? null,
              side: Boolean(x.sideOf),
              order: orders.find((o) => x.orderId === o.id)?.number ?? null,
              orderId: x.orderId ?? null,
              owner: x.owner ?? null,
              reply: x.reply ?? null,
              status: x.status,
              stage: x.stage,
              priority: x.kind === 'safety' ? 'urgent' : x.priority,
              topic: x.topic ?? null,
              outcome: x.outcome ?? null,
              at: x.createdAt.toISOString(),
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
      method: 'get',
      path: `/v1/admin/${section}/:id`,
      summary: 'One ticket: who, about what, and everything said and done',
      params: id,
      response: adminTicket,
      handler: async ({ params }, req) => {
        const x = await Ticket.findOne({ id: params.id, ...mine(req) });
        if (!x) throw notFound('Ticket not found.');
        const [events, person, order, grant, orders, tickets, about, staff, sessions] = await Promise.all([
          TicketEvent.find({ ticketId: x.id }).sort({ at: 1, id: 1 }),
          Account.findById(x.accountId),
          x.orderId ? Order.findById(x.orderId) : null,
          RoleGrant.findOne({ accountId: x.accountId, role: x.role }),
          Order.count({ customerId: x.accountId }),
          Ticket.count({ accountId: x.accountId }),
          Case.findOne({ ticketId: x.id }).sort({ createdAt: -1 }),
          helpers(),
          Session.find({ accountId: x.accountId, expiresAt: { $gt: new Date() } })
            .sort({ updatedAt: -1 })
            .limit(10),
        ]);
        const shop = order && (await Business.findById(order.businessId));
        const gone = !person || Boolean(person.deletion);
        return {
          id: x.id,
          kind: x.kind,
          message: x.message,
          status: x.status,
          stage: x.stage,
          priority: x.kind === 'safety' ? 'urgent' : x.priority,
          topic: x.topic ?? null,
          outcome: x.outcome ?? null,
          owner: x.ownerId ? { id: x.ownerId, name: x.owner ?? '' } : null,
          at: x.createdAt.toISOString(),
          firstReplyAt: iso(x.firstReplyAt),
          resolvedAt: iso(x.resolvedAt),
          reopened: x.reopened,
          person: {
            accountId: x.accountId,
            name: gone ? 'Deleted account' : person.name || 'No name',
            phone: gone ? '' : maskPhone(person.phone),
            role: x.role,
            since: iso(person?.createdAt),
            orders,
            tickets,
            limits: person?.limits ?? [],
            devices: sessions.map((s) => ({
              device: s.device ?? 'Unknown phone',
              app: s.app ?? null,
              lastUsed: s.updatedAt.toISOString(),
            })),
            record:
              x.role === 'business' && grant?.businessId
                ? { kind: 'business' as const, id: grant.businessId }
                : x.role === 'rider' && grant?.riderId
                  ? { kind: 'rider' as const, id: grant.riderId }
                  : null,
          },
          order: order && {
            id: order.id,
            number: order.number,
            status: order.status,
            total: order.total,
            business: { id: order.businessId, name: shop?.name ?? '' },
            riderId: order.riderId ?? null,
            payment: `${order.paymentMethod} ${order.paymentStatus}`,
          },
          caseId: about?.id ?? null,
          events: events.map((e) => ({ kind: e.kind, text: e.text, by: e.by, at: e.at.toISOString() })),
          staff,
        };
      },
    });
    api.route({
      ...tickets,
      method: 'post',
      path: `/v1/admin/${section}/:id`,
      summary: 'Take, assign, sort, answer, note, pass up, resolve or reopen a ticket',
      params: id,
      body: ticketBody,
      response: okResponse,
      handler: async ({ params, body }, req) => {
        const { user } = adminOf(req);
        const now = new Date();
        const before = await Ticket.findOne({ id: params.id, ...mine(req) });
        if (!before) throw notFound('Ticket not found.');
        if (body.action === 'resolve' && ['dispute', 'appeal'].includes(before.kind))
          throw new ApiError(409, 'DECIDE_IT', 'A dispute ends with a decision. Use Decide.');
        if (body.action === 'dispute' && before.kind !== 'support')
          throw new ApiError(409, 'ALREADY_ONE', 'This can’t be made a dispute.');
        if (body.action === 'reopen' && before.sideOf)
          throw new ApiError(409, 'A_SIDE', 'Reopen the dispute this belongs to.');
        const reopening = body.action === 'reopen';
        if (body.action !== 'note' && (before.status === 'open') === reopening)
          throw new ApiError(
            409,
            reopening ? 'STILL_OPEN' : 'NOT_OPEN',
            reopening ? 'This ticket is open.' : 'This ticket is already closed.',
          );
        const to = body.action === 'assign' ? await AdminUser.findOne({ id: body.to, active: true }) : user;
        if (!to) throw notFound('Staff member not found.');
        const owner = { owner: to.name, ownerId: to.id };
        const [label, kind, text, set] = (() => {
          switch (body.action) {
            case 'take':
              return ['Took a ticket', 'assigned', to.name, owner] as const;
            case 'assign':
              return ['Assigned a ticket', 'assigned', to.name, owner] as const;
            case 'reply':
              return [
                'Replied to a ticket',
                'reply',
                body.text,
                {
                  reply: body.text,
                  ...(!before.ownerId && owner),
                  ...(!before.firstReplyAt && { firstReplyAt: now }),
                },
              ] as const;
            case 'note':
              return ['Added a note to a ticket', 'note', body.text, {}] as const;
            case 'sort':
              return [
                'Sorted a ticket',
                'priority',
                `${body.priority} priority${body.topic ? `, ${body.topic.replaceAll('_', ' ')}` : ''}`,
                { priority: body.priority, ...(body.topic && { topic: body.topic }) },
              ] as const;
            case 'pending':
              return [
                'Marked a ticket as waiting for an answer',
                'stage',
                'pending',
                { stage: 'pending' },
              ] as const;
            case 'escalate':
              return [
                'Escalated a ticket',
                'stage',
                `Escalated: ${body.text}`,
                { stage: 'escalated' },
              ] as const;
            case 'dispute':
              return [
                'Opened a dispute from a ticket',
                'dispute',
                'Now a dispute',
                {
                  kind: 'dispute',
                  reference: before.reference ?? newReference('KD'),
                  category: before.category ?? 'other',
                },
              ] as const;
            case 'resolve':
              return [
                'Resolved a ticket',
                'resolved',
                body.text,
                { status: 'resolved', resolvedBy: user.email, outcome: body.text, resolvedAt: now },
              ] as const;
            case 'reopen':
              return ['Reopened a ticket', 'reopened', body.text, { status: 'open', stage: 'open' }] as const;
          }
        })();
        await act(
          req,
          label,
          params.id,
          async (session) => {
            if (Object.keys(set).length || reopening) {
              const done = await Ticket.updateOne(
                { id: before.id, status: before.status },
                {
                  $set: { ...set },
                  ...(reopening && {
                    $inc: { reopened: 1 },
                    $unset: { resolvedAt: 1, decision: 1, atFault: 1, decidedBy: 1 },
                  }),
                },
                { session },
              );
              if (!done.matchedCount)
                throw new ApiError(409, 'NOT_OPEN', 'Someone else has just changed this.');
            }
            await TicketEvent.create({ ticketId: before.id, kind, text, by: user.name }, { session });
          },
          {
            subject: ['ticket', before.id],
            ...(['escalate', 'resolve', 'reopen'].includes(body.action) && { reason: text }),
          },
        );
        if (body.action === 'reply' && ['dispute', 'appeal'].includes(before.kind))
          deps.background(tellThem(deps, before, 'KIOSK answered your report', body.text), 'Dispute reply');
        else if (body.action === 'reply' || body.action === 'resolve')
          deps.background(
            notify(
              deps,
              [before.accountId],
              { title: 'KIOSK support', body: body.text },
              { to: before.role, sms: true },
            ),
            'Ticket reply',
          );
        return { ok: true as const };
      },
    });
  }
  api.route({
    ...common,
    use: requireSection('support'),
    method: 'get',
    path: '/v1/admin/support-times',
    summary: 'How long people wait for a first answer and for an end, over 30 days',
    response: adminSupportTimes,
    handler: async (_input, req) => {
      const x = t.tickets;
      const since = new Date(Date.now() - 30 * 86_400_000);
      const minutes = (to: typeof x.firstReplyAt | typeof x.resolvedAt) =>
        sql`round((percentile_cont(0.5) within group (order by extract(epoch from ${to} - ${x.createdAt}) / 60) filter (where ${to} is not null))::numeric, 1)::float8`;
      const [[times], [open], people, topics] = await Promise.all([
        Ticket.totals<{
          answered: number;
          firstReply: number | null;
          resolved: number;
          resolution: number | null;
          reopened: number;
        }>(
          {
            answered: sql`count(${x.firstReplyAt})`,
            firstReply: minutes(x.firstReplyAt),
            resolved: sql`count(${x.resolvedAt})`,
            resolution: minutes(x.resolvedAt),
            reopened: sql`count(*) filter (where ${x.reopened} > 0)`,
          },
          { ...ticketsOf(req), createdAt: { $gte: since } },
        ),
        Ticket.totals<{ n: number; oldest: Date | null }>(
          { n: sql`count(*)`, oldest: sql`min(${x.createdAt})` },
          { ...ticketsOf(req), status: 'open' },
        ),
        Ticket.totals<{ name: string; open: number; resolved: number }>(
          {
            name: sql`${x.owner}`,
            open: sql`count(*) filter (where ${x.status} = 'open')`,
            resolved: sql`count(*) filter (where ${x.resolvedAt} >= ${since})`,
          },
          { ...ticketsOf(req), owner: { $exists: true } },
          sql`group by 1 order by 2 desc, 3 desc limit 50`,
        ),
        Ticket.totals<{ topic: string; now: number; before: number }>(
          {
            topic: sql`coalesce(${x.topic}, 'not sorted')`,
            now: sql`count(*) filter (where ${x.createdAt} >= ${since})`,
            before: sql`count(*) filter (where ${x.createdAt} < ${since})`,
          },
          { ...ticketsOf(req), createdAt: { $gte: new Date(Date.now() - 60 * 86_400_000) } },
          sql`group by 1 order by 2 desc, 3 desc`,
        ),
      ]);
      return {
        days: 30,
        ...times!,
        open: open!.n,
        oldest: open!.oldest ? new Date(open!.oldest).toISOString() : null,
        byPerson: people,
        topics,
        channels: channelsOf(deps),
      };
    },
  });

  // ---- Trust and safety ----
  const safety = { ...common, use: requireSection('safety') } as const;
  const label = async (subjects: { subjectKind: Subject; subjectId: string }[]) => {
    const ids = (kind: Subject) => subjects.filter((s) => s.subjectKind === kind).map((s) => s.subjectId);
    const riders = await Rider.find({ id: { $in: ids('rider') } });
    const [staff, people, shops, orders, products, payments] = await Promise.all([
      AdminUser.find({ id: { $in: ids('staff') } }),
      Account.find({ id: { $in: [...ids('customer'), ...riders.map((r) => r.accountId)] } }),
      Business.find({ id: { $in: ids('business') } }).select('name'),
      Order.find({ id: { $in: ids('order') } }).select('number'),
      Product.find({ id: { $in: ids('product') } }).select('name'),
      Payment.find({ id: { $in: ids('payment') } }),
    ]);
    const person = (accountId: string | undefined) =>
      people.find((p) => p.id === accountId)?.name || 'No name';
    return (kind: Subject, subjectId: string): string => {
      if (kind === 'staff') return staff.find((s) => s.id === subjectId)?.name ?? 'Someone who left';
      if (kind === 'customer') return person(subjectId);
      if (kind === 'rider') return person(riders.find((r) => r.id === subjectId)?.accountId);
      if (kind === 'business') return shops.find((b) => b.id === subjectId)?.name ?? 'A business';
      if (kind === 'order') return orders.find((o) => o.id === subjectId)?.number ?? 'An order';
      if (kind === 'product') return products.find((p) => p.id === subjectId)?.name ?? 'A removed product';
      return payments.find((p) => p.id === subjectId)?.mpesaReceipt ?? 'A payment';
    };
  };
  const caseRows = async (found: CaseDoc[]) => {
    const [name, staff] = await Promise.all([label(found), helpers()]);
    return found.map((c) => ({
      id: c.id,
      number: c.number,
      kind: c.kind,
      title: c.title,
      subject: { kind: c.subjectKind, id: c.subjectId, name: name(c.subjectKind, c.subjectId) },
      priority: c.priority,
      status: c.status,
      owner: c.ownerId ? (staff.find((s) => s.id === c.ownerId)?.name ?? 'Someone who left') : null,
      at: c.createdAt.toISOString(),
    }));
  };
  api.route({
    ...safety,
    method: 'get',
    path: '/v1/admin/cases',
    summary: 'Investigations, and patterns that may deserve one',
    query: pageQuery,
    response: adminCases,
    handler: async ({ query }, req) => {
      const match = {
        ...(query.view === 'open' && { status: { $ne: 'closed' as const } }),
        ...(query.view === 'mine' && { status: { $ne: 'closed' as const }, ownerId: adminOf(req).user.id }),
        ...(query.view === 'escalated' && { status: 'escalated' as const }),
        ...(query.view === 'closed' && { status: 'closed' as const }),
        ...(query.view === 'complaints' && {
          status: { $ne: 'closed' as const },
          kind: { $in: ['customer_report', 'business_complaint', 'rider_complaint'] },
        }),
        ...(query.q && {
          $or: [{ title: like(query.q) }, { number: like(query.q) }, { summary: like(query.q) }],
        }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total, open, signals] = await Promise.all([
        Case.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Case.count(match),
        Case.count({ status: { $ne: 'closed' } }),
        signalsNow(),
      ]);
      const name = await label(
        signals.map((s) => ({ subjectKind: s.subject.kind, subjectId: s.subject.id })),
      );
      return {
        rows: await caseRows(found),
        total,
        page: query.page,
        pageSize: PAGE,
        open,
        signals: signals.map((s) => ({
          ...s,
          subject: { ...s.subject, name: name(s.subject.kind, s.subject.id) },
        })),
      };
    },
  });
  /** Whatever a case is about has to exist, here. */
  const subjectExists = async (kind: Subject, subjectId: string): Promise<string | undefined> => {
    const missing = () => notFound('What the case is about wasn’t found.');
    if (kind === 'order') return (await Order.findById(subjectId).orFail(missing)).id;
    if (kind === 'payment') return (await Payment.findById(subjectId).orFail(missing)).orderId;
    if (kind === 'customer') await Account.findById(subjectId).orFail(missing);
    else if (kind === 'business') await Business.findById(subjectId).orFail(missing);
    else if (kind === 'rider') await Rider.findById(subjectId).orFail(missing);
    else await Product.findById(subjectId).orFail(missing);
    return undefined;
  };
  api.route({
    ...safety,
    method: 'post',
    path: '/v1/admin/cases',
    summary: 'Open a case',
    status: 201,
    body: caseBody,
    response: madeResponse,
    handler: async ({ body }, req) => {
      const { user } = adminOf(req);
      const ticket = body.ticketId ? await Ticket.findById(body.ticketId) : null;
      if (body.ticketId && !ticket) throw notFound('Ticket not found.');
      const orderId = (await subjectExists(body.subjectKind, body.subjectId)) ?? ticket?.orderId;
      const number = await nextCaseNumber();
      const made = await act(
        req,
        `Opened a case: ${body.title}`,
        number,
        (session) => openCase(number, { ...body, orderId }, user, session),
        { subject: [body.subjectKind, body.subjectId], reason: body.summary },
      );
      return { ok: true as const, id: made.id };
    },
  });
  api.route({
    ...safety,
    method: 'get',
    path: '/v1/admin/cases/:id',
    summary: 'One case with its evidence and decisions',
    params: id,
    response: adminCase,
    handler: async ({ params }) => {
      const found = await Case.findById(params.id);
      if (!found) throw notFound('Case not found.');
      const [events, others, order, staff] = await Promise.all([
        CaseEvent.find({ caseId: found.id }).sort({ at: 1, id: 1 }),
        Case.find({ subjectKind: found.subjectKind, subjectId: found.subjectId, id: { $ne: found.id } })
          .sort({ createdAt: -1 })
          .limit(20),
        found.orderId ? Order.findById(found.orderId) : null,
        helpers(),
      ]);
      const [row] = await caseRows([found]);
      return {
        ...row!,
        summary: found.summary,
        openedBy: found.openedBy,
        outcome: found.outcome ?? null,
        decision: found.decision ?? null,
        closedBy: found.closedBy ?? null,
        closedAt: iso(found.closedAt),
        order: order && { id: order.id, number: order.number },
        ticketId: found.ticketId ?? null,
        events: events.map((e) => ({
          kind: e.kind,
          text: e.text,
          link: e.linkKind && e.linkId ? { kind: e.linkKind, id: e.linkId } : null,
          by: e.by,
          at: e.at.toISOString(),
        })),
        others: await caseRows(others),
        staff,
      };
    },
  });
  api.route({
    ...safety,
    method: 'post',
    path: '/v1/admin/cases/:id',
    summary: 'Add a note or evidence, assign, escalate, close with a decision, or reopen',
    params: id,
    body: caseActBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const { user } = adminOf(req);
      const found = await Case.findById(params.id);
      if (!found) throw notFound('Case not found.');
      if ((found.status === 'closed') !== (body.action === 'reopen'))
        throw new ApiError(
          409,
          'WRONG_STAGE',
          found.status === 'closed' ? 'This case is closed.' : 'This case is open.',
        );
      if (body.action === 'close' || body.action === 'reopen') await needPower(req, 'safety');
      const to = body.action === 'assign' ? await AdminUser.findOne({ id: body.to, active: true }) : null;
      if (body.action === 'assign' && !to) throw notFound('Staff member not found.');
      const change = {
        note: {},
        evidence: {},
        assign: { ownerId: to?.id, ...(found.status === 'open' && { status: 'investigating' as const }) },
        status: { ...(body.action === 'status' && { status: body.status }) },
        close: {
          status: 'closed' as const,
          closedBy: user.email,
          closedAt: new Date(),
          ...(body.action === 'close' && { outcome: body.outcome, decision: body.reason }),
        },
        reopen: { status: 'investigating' as const },
      }[body.action];
      const event = {
        note: 'note',
        evidence: 'evidence',
        assign: 'assigned',
        status: 'status',
        close: 'decision',
        reopen: 'reopened',
      } as const;
      const text =
        'text' in body
          ? body.text
          : body.action === 'assign'
            ? to!.name
            : body.action === 'status'
              ? `${body.status}: ${body.reason}`
              : body.action === 'close'
                ? `${body.outcome.replaceAll('_', ' ')}: ${body.reason}`
                : body.reason;
      await act(
        req,
        `Case: ${event[body.action]}`,
        found.number,
        async (session) => {
          if (Object.keys(change).length) {
            const done = await Case.updateOne(
              { id: found.id, status: found.status },
              {
                $set: change,
                ...(body.action === 'reopen' && {
                  $unset: { outcome: 1, decision: 1, closedBy: 1, closedAt: 1 },
                }),
              },
              { session },
            );
            if (!done.matchedCount)
              throw new ApiError(409, 'CHANGED', 'Someone else has just changed this case.');
          }
          await CaseEvent.create(
            {
              caseId: found.id,
              kind: event[body.action],
              text,
              by: user.name,
              ...(body.action === 'evidence' &&
                body.linkId && { linkKind: body.linkKind, linkId: body.linkId }),
            },
            { session },
          );
        },
        { subject: ['case', found.id], ...('reason' in body && { reason: body.reason }) },
      );
      return { ok: true as const };
    },
  });

  // ---- Customers ----
  const noteOnCase = async (caseId: string | undefined, text: string, by: string, session: Tx) => {
    if (!caseId) return;
    if (!(await Case.exists({ id: caseId, status: { $ne: 'closed' } }, { session })))
      throw notFound('That case isn’t open.');
    await CaseEvent.create({ caseId, kind: 'restriction', text, by }, { session });
  };
  api.route({
    ...common,
    use: requireSection('customers'),
    method: 'post',
    path: '/v1/admin/customers/:id/limits',
    summary: 'Stop someone ordering, paying cash, using offers or signing in, for a while or until lifted',
    params: id,
    body: limitsBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'safety');
      const person = await Account.findOne({ id: params.id, deletion: { $exists: false } });
      if (!person) throw notFound('Customer not found.');
      const until = body.until ? new Date(body.until) : undefined;
      if (until && until <= new Date())
        throw new ApiError(400, 'IN_THE_PAST', 'Choose a time still to come.');
      const limits = [...new Set(body.limits)];
      const text = limits.length
        ? `${limits.join(', ')} stopped ${until ? `until ${until.toISOString()}` : 'until lifted'}: ${body.reason}`
        : `Lifted: ${body.reason}`;
      await act(
        req,
        limits.length ? 'Restricted a customer' : 'Lifted a customer’s restrictions',
        person.id,
        async (session) => {
          await Account.updateOne(
            { id: person.id },
            {
              $set: { limits, limitsReason: body.reason, ...(until && { limitsUntil: until }) },
              ...(!until && { $unset: { limitsUntil: 1 } }),
            },
            { session },
          );
          await noteOnCase(body.caseId, text, adminOf(req).user.name, session);
        },
        {
          subject: ['customer', person.id],
          reason: body.reason,
          before: { limits: person.limits, until: person.limitsUntil },
          after: { limits, until },
        },
      );
      if (limits.includes('everything')) await endSessions(deps, { accountId: person.id });
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: requireSection('customers'),
    method: 'post',
    path: '/v1/admin/customers/:id/sign-out',
    summary: 'End every sign-in, for someone who lost their phone. They sign in again with a code.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const person = await Account.findOne({ id: params.id, deletion: { $exists: false } });
      if (!person) throw notFound('Customer not found.');
      const ended = await endSessions(deps, { accountId: person.id });
      await record(req, 'Signed a customer out everywhere', person.id, undefined, {
        subject: ['customer', person.id],
        reason: body.reason,
        after: { ended },
      });
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: requireSection('customers'),
    method: 'get',
    path: '/v1/admin/customers/:id',
    summary: 'One customer: account, orders, money, support, restrictions, rewards and consent',
    params: id,
    response: adminCustomer,
    handler: async ({ params }) => {
      const person = await Account.findById(params.id);
      if (!person) throw notFound('Customer not found.');
      const mine = { customerId: person.id };
      const o = t.orders;
      const howMany = (only: ReturnType<typeof sql>) => sql`count(*) filter (where ${only})`;
      const [
        grants,
        addresses,
        sessions,
        [totals],
        orders,
        tickets,
        cases,
        moves,
        points,
        referrals,
        consents,
        used,
      ] = await Promise.all([
        RoleGrant.find({ accountId: person.id }),
        Address.find({ accountId: person.id }),
        Session.find({ accountId: person.id, expiresAt: { $gt: new Date() } }).sort({ updatedAt: -1 }),
        Order.totals<{ orders: number; delivered: number; cancelled: number; failed: number; spent: number }>(
          {
            orders: sql`count(*)`,
            delivered: howMany(sql`${o.status} = 'delivered'`),
            cancelled: howMany(sql`${o.status} in ('cancelled', 'rejected')`),
            failed: howMany(sql`${o.failReason} is not null`),
            spent: sql`coalesce(sum(${o.total}) filter (where ${o.status} = 'delivered'), 0)`,
          },
          mine,
        ),
        Order.find(mine).sort({ createdAt: -1 }).limit(20),
        Ticket.find({ accountId: person.id }).sort({ createdAt: -1 }).limit(20),
        Case.find({ subjectKind: 'customer', subjectId: person.id }).sort({ createdAt: -1 }).limit(20),
        CreditMove.find({ accountId: person.id }).sort({ createdAt: -1 }).limit(20),
        pointsOf(person.id),
        Referral.find({ $or: [{ referrerId: person.id }, { friendId: person.id }] })
          .sort({ createdAt: -1 })
          .limit(20),
        Consent.find({ accountId: person.id }).sort({ at: -1 }).limit(20),
        Order.totals<{ code: string; uses: number; saved: number }>(
          { code: sql`${o.code}`, uses: sql`count(*)`, saved: sql`sum(${o.discount})` },
          { ...mine, code: { $exists: true } },
          sql`group by 1 order by 2 desc limit 20`,
        ),
      ]);
      const everyOrder = {
        $sql: sql`${t.payments.orderId} in (select id from ${o} where ${o.customerId} = ${person.id})`,
      };
      const refundOf = {
        $sql: sql`${t.refunds.orderId} in (select id from ${o} where ${o.customerId} = ${person.id})`,
      };
      const [payments, refunds, [back], shops, caseList] = await Promise.all([
        Payment.find(everyOrder).sort({ createdAt: -1 }).limit(20),
        Refund.find(refundOf).sort({ createdAt: -1 }).limit(20),
        Refund.totals<{ amount: number }>(
          { amount: sql`coalesce(sum(${t.refunds.amount}), 0)` },
          { ...refundOf, status: { $in: ['approved', 'paid'] } },
        ),
        Business.find({ id: { $in: orders.map((x) => x.businessId) } }).select('name'),
        caseRows(cases),
      ]);
      const numbers = await Order.find({ id: { $in: payments.flatMap((p) => p.orderId ?? []) } }).select(
        'number',
      );
      const gone = Boolean(person.deletion);
      const { trail, timeline, messages } = await storyOf(person);
      return {
        trail,
        timeline,
        messages,
        id: person.id,
        name: gone ? 'Deleted account' : person.name,
        phone: gone ? '' : maskPhone(person.phone),
        email: person.email ? maskEmail(person.email) : null,
        // Nobody has an account without having entered a code sent to its number.
        verified: !gone,
        country: COUNTRIES[here().code as CountryCode].name,
        language: person.language,
        joined: person.createdAt.toISOString(),
        lastSeen: iso(sessions[0]?.updatedAt),
        deleted: gone,
        credit: person.credit,
        points: points.balance,
        referralCode: person.referralCode ?? null,
        limits: person.limits,
        limitsUntil: iso(person.limitsUntil),
        limitsReason: person.limits.length ? (person.limitsReason ?? null) : null,
        roles: grants.map((g) => ({
          role: g.role,
          status: g.status,
          businessId: g.businessId ?? null,
          riderId: g.riderId ?? null,
        })),
        addresses: addresses.map((a) => ({ label: a.label, estate: a.estate })),
        devices: sessions.map((s) => ({
          device: s.device ?? 'Unknown phone',
          app: s.app ?? null,
          signedIn: s.createdAt.toISOString(),
          lastUsed: s.updatedAt.toISOString(),
        })),
        totals: { ...totals!, refunded: Number(back!.amount) },
        orders: orders.map((x) => ({
          id: x.id,
          number: x.number,
          at: x.createdAt.toISOString(),
          business: shops.find((b) => b.id === x.businessId)?.name ?? '',
          total: x.total,
          status: x.status,
        })),
        payments: payments.map((p) => ({
          id: p.id,
          at: p.createdAt.toISOString(),
          method: p.method,
          amount: p.amount,
          status: p.status,
          receipt: p.mpesaReceipt ?? null,
          order: numbers.find((n) => n.id === p.orderId)?.number ?? null,
        })),
        refunds: refunds.map((r) => ({
          id: r.id,
          at: r.createdAt.toISOString(),
          amount: r.amount,
          reason: r.reason,
          status: r.status,
        })),
        tickets: tickets.map((x) => ({
          id: x.id,
          at: x.createdAt.toISOString(),
          kind: x.kind,
          message: x.message,
          status: x.status,
        })),
        cases: caseList,
        promotions: used,
        referrals: referrals.map((r) => ({
          at: r.createdAt.toISOString(),
          direction: r.referrerId === person.id ? ('invited' as const) : ('was_invited' as const),
          status: r.status,
        })),
        creditMoves: moves.map((m) => ({ at: m.createdAt.toISOString(), amount: m.change, kind: m.kind })),
        consents: consents.map((c) => ({
          kind: c.kind,
          given: c.given,
          source: c.source,
          at: c.at.toISOString(),
        })),
      };
    },
  });

  // ---- The rest of a business's and a rider's record ----
  const ticketLines = (list: TicketDoc[]) =>
    list.map((x) => ({
      id: x.id,
      at: x.createdAt.toISOString(),
      kind: x.kind,
      message: x.message,
      status: x.status,
    }));
  const payoutLines = async (req: Request, payee: { payeeType: 'business' | 'rider'; payeeId: string }) =>
    can(req, 'payouts')
      ? (await Payout.find(payee).sort({ createdAt: -1 }).limit(12)).map((p) => ({
          id: p.id,
          at: p.createdAt.toISOString(),
          net: p.net,
          status: p.status,
          receipt: p.mpesaRef ?? null,
        }))
      : [];
  const month = () => ({ createdAt: { $gte: dayStart(29) } });
  const orderCounts = {
    delivered: sql`count(*) filter (where ${t.orders.status} = 'delivered')`,
    failed: sql`count(*) filter (where ${t.orders.failReason} is not null)`,
  };
  api.route({
    ...common,
    use: requireSection('businesses'),
    method: 'get',
    path: '/v1/admin/businesses/:id/record',
    summary: 'A business’s branches, staff, products, orders, payouts and complaints',
    params: id,
    response: adminBusinessRecord,
    handler: async ({ params }, req) => {
      const shop = await Business.findById(params.id);
      if (!shop) throw notFound('Business not found.');
      const ofShop = { businessId: shop.id };
      const p = t.products;
      const [branches, staff, [products], [counts], orders, payouts, cases] = await Promise.all([
        Business.find({ parentId: shop.id }).sort({ name: 1 }),
        Staff.find(ofShop),
        Product.totals<{ all: number; available: number; out: number; hidden: number }>(
          {
            all: sql`count(*)`,
            available: sql`count(*) filter (where ${p.available})`,
            out: sql`count(*) filter (where ${p.stock} = 0)`,
            hidden: sql`count(*) filter (where ${p.blocked})`,
          },
          ofShop,
        ),
        Order.totals<{
          orders: number;
          delivered: number;
          declined: number;
          cancelled: number;
          sales: number;
          commission: number;
        }>(
          {
            orders: sql`count(*)`,
            delivered: orderCounts.delivered,
            declined: sql`count(*) filter (where ${t.orders.status} = 'rejected')`,
            cancelled: sql`count(*) filter (where ${t.orders.status} = 'cancelled')`,
            sales: sql`coalesce(sum(${t.orders.subtotal}) filter (where ${t.orders.status} = 'delivered'), 0)`,
            commission: sql`coalesce(sum(${t.orders.commission}) filter (where ${t.orders.status} = 'delivered'), 0)`,
          },
          { ...ofShop, ...month() },
        ),
        Order.find(ofShop).sort({ createdAt: -1 }).limit(15),
        payoutLines(req, { payeeType: 'business', payeeId: shop.id }),
        Case.find({ subjectKind: 'business', subjectId: shop.id }).sort({ createdAt: -1 }).limit(20),
      ]);
      const [people, tickets] = await Promise.all([
        Account.find({ id: { $in: staff.map((x) => x.accountId) } }),
        Ticket.find({
          $or: [
            { orderId: { $in: orders.map((o) => o.id) } },
            { role: 'business', accountId: { $in: staff.map((x) => x.accountId) } },
          ],
        })
          .sort({ createdAt: -1 })
          .limit(20),
      ]);
      return {
        branches: branches.map((x) => ({ id: x.id, name: x.name, estate: x.estate, status: x.status })),
        staff: staff.map((x) => {
          const person = people.find((a) => a.id === x.accountId);
          return {
            name: person?.name || 'No name',
            phone: maskPhone(person?.phone),
            role: x.staffRole,
            active: x.active,
          };
        }),
        products: products!,
        month: counts!,
        lastOrder: iso(orders[0]?.createdAt),
        featuredUntil: iso(shop.featuredUntil),
        orders: orders.map((x) => ({
          id: x.id,
          number: x.number,
          at: x.createdAt.toISOString(),
          total: x.total,
          status: x.status,
        })),
        payouts,
        tickets: ticketLines(tickets),
        cases: await caseRows(cases),
      };
    },
  });
  api.route({
    ...common,
    use: requireSection('businesses'),
    method: 'post',
    path: '/v1/admin/businesses/:id/feature',
    summary:
      'Show a business first under Recommended until a date, or stop. It isn’t an advert and costs nothing.',
    params: id,
    body: featureBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'suspend');
      const shop = await Business.findById(params.id);
      if (!shop) throw notFound('Business not found.');
      const until = body.until ? new Date(body.until) : null;
      if (until && (until <= new Date() || until.getTime() > Date.now() + 90 * 86_400_000))
        throw new ApiError(400, 'BAD_DATE', 'Choose a day in the next 90 days.');
      if (until && shop.status !== 'active')
        throw new ApiError(409, 'NOT_ACTIVE', 'Only a business that is trading can be featured.');
      await act(
        req,
        until ? 'Featured a business' : 'Stopped featuring a business',
        shop.name,
        (session) =>
          Business.updateOne(
            { id: shop.id },
            until ? { $set: { featuredUntil: until } } : { $unset: { featuredUntil: 1 } },
            { session },
          ),
        {
          subject: ['business', shop.id],
          reason: body.reason,
          before: { featuredUntil: iso(shop.featuredUntil) },
          after: { featuredUntil: until?.toISOString() ?? null },
        },
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...common,
    use: requireSection('riders'),
    method: 'get',
    path: '/v1/admin/riders/:id/record',
    summary: 'A rider’s hours, failed deliveries, payouts, cash and complaints',
    params: id,
    response: adminRiderRecord,
    handler: async ({ params }, req) => {
      const rider = await Rider.findById(params.id);
      if (!rider) throw notFound('Rider not found.');
      const [[trips], [orders], shifts, failures, payouts, cash, tickets, cases] = await Promise.all([
        Job.totals<{ trips: number; earned: number }>(
          { trips: sql`count(*)`, earned: sql`coalesce(sum(${t.jobs.earnings}), 0)` },
          { riderId: rider.id, status: 'completed', ...month() },
        ),
        Order.totals<{ delivered: number; failed: number }>(orderCounts, { riderId: rider.id, ...month() }),
        RiderShift.find({ riderId: rider.id, at: { $gte: dayStart(29) } }).sort({ at: -1 }),
        Order.find({ riderId: rider.id, failReason: { $exists: true } })
          .sort({ updatedAt: -1 })
          .limit(15),
        payoutLines(req, { payeeType: 'rider', payeeId: rider.id }),
        can(req, 'finance')
          ? LedgerEntry.find({
              riderId: rider.id,
              $or: [{ debit: 'rider_cash' }, { credit: 'rider_cash' }],
            })
              .sort({ at: -1 })
              .limit(15)
          : [],
        Ticket.find({ accountId: rider.accountId, role: 'rider' }).sort({ createdAt: -1 }).limit(20),
        Case.find({ subjectKind: 'rider', subjectId: rider.id }).sort({ createdAt: -1 }).limit(20),
      ]);
      // Each change of status lasts until the next one, or until now.
      const online = shifts.reduce(
        (ms, x, i) =>
          x.status === 'offline' ? ms : ms + (shifts[i - 1]?.at ?? new Date()).getTime() - x.at.getTime(),
        0,
      );
      return {
        month: { ...trips!, ...orders!, hoursOnline: Math.round(online / 360_000) / 10 },
        shifts: shifts.slice(0, 40).map((x) => ({ status: x.status, at: x.at.toISOString() })),
        failures: failures.map((x) => ({
          orderId: x.id,
          number: x.number,
          at: x.updatedAt.toISOString(),
          why: x.failReason!.replaceAll('_', ' '),
        })),
        payouts,
        cash: cash.map((e) => ({
          at: e.at.toISOString(),
          amount: e.debit === 'rider_cash' ? e.amount : -e.amount,
          what: e.type.replaceAll('_', ' '),
        })),
        hasEmergencyContact: Boolean(rider.emergency),
        tickets: ticketLines(tickets),
        cases: await caseRows(cases),
      };
    },
  });
}

/** What KIOSK can really send with now. Anything without a provider says so. */
export function channelsOf({ env }: Deps) {
  const sms = Boolean(env.AT_API_KEY);
  return [
    { name: 'In-app notification', on: true, detail: 'To phones where the person turned them on' },
    { name: 'SMS', on: sms, detail: sms ? 'Africa’s Talking' : 'No SMS provider is set up here' },
    { name: 'WhatsApp', on: false, detail: 'KIOSK isn’t connected to WhatsApp' },
    { name: 'Email', on: false, detail: 'KIOSK isn’t connected to an email provider' },
  ];
}
