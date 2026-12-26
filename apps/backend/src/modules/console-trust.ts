import { RISK_OUTCOMES, RISK_RULES, type RiskSubject } from '@kiosk/shared-types';
import {
  adminAssessment,
  adminAssessments,
  askSideBody,
  assessBody,
  countedResponse,
  decideBody,
  disputeEvidence,
  linkResponse,
  madeResponse,
  objectId,
  okResponse,
  pageQuery,
  priceHistory,
  trailResponse,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, forbidden, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import { AdminUser } from '../models/admin';
import { Account } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Ticket, TicketFile, type TicketDoc } from '../models/payments';
import { RiskAssessment, type RiskAssessmentDoc } from '../models/trust';
import { audit } from '../services/audit';
import { nextCaseNumber, openCase } from '../services/cases';
import { configAt } from '../services/config';
import { askSide, decide, labelOf, linkTo, stillHeld, tellThem, whyNotAppeal } from '../services/disputes';
import { evidenceOf, trailOf } from '../services/evidence';
import { pricesOf } from '../services/prices';
import { assess, lastRun, levelOf } from '../services/risk';
import { askRefund } from '../services/settle';
import { act, may, needPower, PAGE, paging, record, ticketsOf } from './console';

/** The evidence behind a dispute, how it is decided, and the people and shops that the warning signs point at. */
export function consoleTrustRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const id = z.object({ id: objectId });
  const disputes = { tag: 'Admin: people', security: 'admin', use: requireSection('disputes') } as const;
  const oneOf = async (req: Request, ticketId: string): Promise<TicketDoc> => {
    const found = await Ticket.findOne({
      id: ticketId,
      kind: { $in: ['dispute', 'appeal'] },
      ...ticketsOf(req),
    });
    if (!found) throw notFound('Dispute not found.');
    return found;
  };
  const about = (ticket: TicketDoc) => ['ticket', ticket.id] as const;

  api.route({
    ...disputes,
    method: 'get',
    path: '/v1/admin/disputes/:id/evidence',
    summary:
      'What KIOSK has on record: every step of the order and who made it, confirmed payments, refunds, files, both sides and everything said',
    params: id,
    response: disputeEvidence,
    handler: async ({ params }, req) =>
      evidenceOf(await oneOf(req, params.id), {
        id: adminOf(req).user.id,
        canLocate: may(req, 'locate'),
      }),
  });
  api.route({
    ...disputes,
    method: 'post',
    path: '/v1/admin/disputes/:id/trail',
    kind: 'view',
    summary: 'Where the rider’s phone was during this delivery. Opening it is written down.',
    params: id,
    response: trailResponse,
    handler: async ({ params }, req) => {
      await needPower(req, 'locate');
      const ticket = await oneOf(req, params.id);
      const trail = ticket.orderId && (await trailOf(ticket.orderId));
      if (!trail) throw notFound('There’s no trail for this order.');
      await record(req, 'Viewed where a rider went', ticket.reference ?? ticket.id, undefined, {
        subject: about(ticket),
        sensitive: true,
      });
      return trail;
    },
  });
  api.route({
    ...disputes,
    method: 'post',
    path: '/v1/admin/disputes/:id/files/:file',
    kind: 'view',
    summary: 'A short-lived link to a photo or paper that was sent as evidence',
    params: z.object({ id: objectId, file: objectId }),
    response: linkResponse,
    handler: async ({ params }, req) => {
      const ticket = await oneOf(req, params.id);
      const file = await TicketFile.findById(params.file);
      const from = file && (await Ticket.findById(file.ticketId).orFail());
      const family = [ticket.id, ticket.sideOf, ticket.appealOf];
      if (!from || !(family.includes(from.id) || (from.sideOf && family.includes(from.sideOf))))
        throw notFound('File not found.');
      const url = await linkTo(deps, file.fileKey);
      if (!url) throw notFound('This file was removed with its owner’s account.');
      await record(req, 'Viewed evidence in a dispute', ticket.reference ?? ticket.id, undefined, {
        subject: about(ticket),
        sensitive: true,
      });
      return { url };
    },
  });
  api.route({
    ...disputes,
    method: 'post',
    path: '/v1/admin/disputes/:id/ask',
    summary: 'Ask somebody else in the order for their side. They answer in their own app, with photos.',
    status: 201,
    params: id,
    body: askSideBody,
    response: madeResponse,
    handler: async ({ params, body }, req) => {
      const { user } = adminOf(req);
      const ticket = await oneOf(req, params.id);
      if (ticket.status !== 'open') throw new ApiError(409, 'NOT_OPEN', 'This has been decided.');
      if (ticket.sideOf) throw new ApiError(409, 'A_SIDE', 'Ask from the dispute this belongs to.');
      const order = ticket.orderId && (await Order.findById(ticket.orderId));
      if (!order) throw new ApiError(409, 'NO_ORDER', 'This isn’t about one order.');
      const side = await act(
        req,
        `Asked the ${body.who} for their side`,
        ticket.reference ?? ticket.id,
        (session) => askSide(ticket, order, body.who, body.text, user, session),
        { subject: about(ticket), reason: body.text },
      );
      deps.background(
        tellThem(deps, side, 'KIOSK needs your side', `About order ${order.number}. Open the app to answer.`),
        'Dispute notice',
      );
      return { ok: true as const, id: side.id };
    },
  });
  api.route({
    ...disputes,
    method: 'post',
    path: '/v1/admin/disputes/:id/decide',
    summary:
      'Decide a dispute or an appeal, with the explanation they will read. Money back is only recommended here: someone else decides it.',
    params: id,
    body: decideBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      const { user } = adminOf(req);
      const ticket = await oneOf(req, params.id);
      if (ticket.status !== 'open') throw new ApiError(409, 'NOT_OPEN', 'This has already been decided.');
      if (ticket.sideOf)
        throw new ApiError(409, 'A_SIDE', 'Decide the dispute this belongs to. This closes with it.');
      const conflict = whyNotAppeal(ticket, user.id);
      if (conflict) {
        await audit({
          actor: user.email,
          actorId: user.id,
          actorRole: user.role,
          action: 'Tried to decide an appeal against their own decision',
          target: ticket.reference ?? ticket.id,
          subject: about(ticket),
          outcome: 'denied',
        });
        throw forbidden(conflict);
      }
      if (ticket.kind === 'appeal' && ticket.appealAbout !== 'dispute') await needPower(req, 'safety');
      if (body.decision === 'upheld') {
        const still = await stillHeld(ticket, await Account.findById(ticket.accountId));
        if (still) throw new ApiError(409, 'STILL_HELD', still);
      }
      let refund: Awaited<ReturnType<typeof askRefund>> | undefined;
      if (body.refund) {
        if (ticket.role !== 'customer' || !ticket.orderId || !['upheld', 'partly'].includes(body.decision))
          throw new ApiError(
            400,
            'NO_REFUND',
            'Money back goes with a customer’s dispute that KIOSK agrees with.',
          );
        const order = await Order.findById(ticket.orderId).orFail();
        refund = await askRefund(
          order,
          body.refund,
          `${ticket.reference ?? 'Dispute'}: ${body.text}`.slice(0, 300),
          user.id,
        );
      }
      const sides = await act(
        req,
        ticket.kind === 'appeal' ? 'Decided an appeal' : 'Decided a dispute',
        `${ticket.reference ?? ticket.id}: ${labelOf(ticket)}`,
        async (session) => {
          await refund?.(session);
          return decide(ticket, body, user, session);
        },
        {
          subject: about(ticket),
          reason: body.text,
          before: { status: 'open' },
          after: {
            decision: body.decision,
            atFault: body.atFault,
            ...(body.refund && { refund: body.refund }),
          },
        },
      );
      deps.background(
        Promise.all([
          tellThem(
            deps,
            ticket,
            ticket.kind === 'appeal' ? 'We looked again' : 'Your report is decided',
            body.text,
          ),
          ...sides.map((s) =>
            tellThem(deps, s, 'A report is decided', 'KIOSK has decided what it asked you about.'),
          ),
        ]).then(() => undefined),
        'Dispute notice',
      );
      return { ok: true as const };
    },
  });

  // ---- Warning signs ----
  const safety = { tag: 'Admin: insight', security: 'admin', use: requireSection('safety') } as const;
  /** Signs about staff are for those who manage staff, and never for the person themself. */
  const visible = (req: Request) => ({
    $and: [
      may(req, 'staff')
        ? { $or: [{ subjectKind: { $ne: 'staff' as const } }, { subjectId: { $ne: adminOf(req).user.id } }] }
        : { subjectKind: { $ne: 'staff' as const } },
    ],
  });
  const describe = async (found: RiskAssessmentDoc[]): Promise<z.input<typeof adminAssessments>['rows']> => {
    const ids = (kind: RiskSubject) => found.filter((a) => a.subjectKind === kind).map((a) => a.subjectId);
    const [rules, riders, shops, staff] = await Promise.all([
      configAt('risk'),
      Rider.find({ id: { $in: ids('rider') } }),
      Business.find({ id: { $in: ids('business') } }).select('name'),
      AdminUser.find({ id: { $in: [...ids('staff'), ...found.flatMap((a) => a.reviewedBy ?? [])] } }),
    ]);
    const people = await Account.find({
      id: { $in: [...ids('customer'), ...riders.map((r) => r.accountId)] },
    }).select('name');
    const person = (accountId: string | undefined) =>
      people.find((p) => p.id === accountId)?.name || 'No name';
    const name = {
      customer: person,
      rider: (x: string) => person(riders.find((r) => r.id === x)?.accountId),
      business: (x: string) => shops.find((b) => b.id === x)?.name ?? 'A business',
      staff: (x: string) => staff.find((s) => s.id === x)?.name ?? 'Someone who left',
    };
    return found.map((a) => ({
      id: a.id,
      subject: { kind: a.subjectKind, id: a.subjectId, name: name[a.subjectKind](a.subjectId) },
      score: a.score,
      level: levelOf(a.score, rules),
      signs: a.signs.map((s) => {
        const { label, counts, innocent } = RISK_RULES[s.rule];
        return { ...s, label, counts, innocent };
      }),
      at: a.createdAt.toISOString(),
      seenAt: a.seenAt.toISOString(),
      outcome: a.outcome ?? null,
      note: a.note ?? null,
      reviewedBy: a.reviewedBy ? name.staff(a.reviewedBy) : null,
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      caseId: a.caseId ?? null,
    }));
  };
  api.route({
    ...safety,
    method: 'get',
    path: '/v1/admin/assessments',
    summary:
      'Who the warning signs point at, with a score and why. A question for a person, never a verdict.',
    query: pageQuery,
    response: adminAssessments,
    handler: async ({ query }, req) => {
      const open = { outcome: { $exists: false } };
      const kinds: Record<string, object> = {
        done: { outcome: { $exists: true } },
        ...Object.fromEntries(
          (['customer', 'business', 'rider', 'staff'] as const).map((k) => [k, { ...open, subjectKind: k }]),
        ),
      };
      const match = { ...visible(req), ...(kinds[query.view] ?? open) };
      const { skip, limit } = paging(query.page);
      const [found, total, waiting, rules, ran] = await Promise.all([
        RiskAssessment.find(match)
          .sort(query.view === 'done' ? { reviewedAt: -1 } : { score: -1, createdAt: 1 })
          .skip(skip)
          .limit(limit),
        RiskAssessment.count(match),
        RiskAssessment.count({ ...visible(req), ...open }),
        configAt('risk'),
        lastRun(),
      ]);
      return {
        rows: await describe(found),
        total,
        page: query.page,
        pageSize: PAGE,
        open: waiting,
        on: rules.on,
        look: rules.look,
        high: rules.high,
        lastRun: ran,
      };
    },
  });
  api.route({
    ...safety,
    method: 'get',
    path: '/v1/admin/assessments/:id',
    summary: 'One of them: every sign, what else could explain it, and what was made of them before',
    params: id,
    response: adminAssessment,
    handler: async ({ params }, req) => {
      const found = await RiskAssessment.findOne({ id: params.id, ...visible(req) });
      if (!found) throw notFound('Not found.');
      const earlier = await RiskAssessment.find({
        subjectKind: found.subjectKind,
        subjectId: found.subjectId,
        outcome: { $exists: true },
        id: { $ne: found.id },
      })
        .sort({ reviewedAt: -1 })
        .limit(20);
      const [one, ...before] = await describe([found, ...earlier]);
      return {
        ...one!,
        earlier: before.map((b) => ({
          id: b.id,
          score: b.score,
          outcome: b.outcome!,
          note: b.note!,
          by: b.reviewedBy!,
          at: b.reviewedAt!,
        })),
      };
    },
  });
  api.route({
    ...safety,
    method: 'post',
    path: '/v1/admin/assessments/check',
    summary: 'Count the signs now, instead of waiting for the next hour',
    response: countedResponse,
    handler: async (_input, req) => {
      await needPower(req, 'safety');
      if (!(await configAt('risk')).on)
        throw new ApiError(409, 'SIGNS_OFF', 'Warning signs are switched off in Settings.');
      const found = await assess(deps);
      await record(req, 'Counted the warning signs', `${found} to look at`);
      return { ok: true as const, found };
    },
  });
  api.route({
    ...safety,
    method: 'post',
    path: '/v1/admin/assessments/:id',
    summary:
      'Write down what you made of it. It changes nothing for them; opening a case starts an investigation.',
    params: id,
    body: assessBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'safety');
      const { user } = adminOf(req);
      const found = await RiskAssessment.findOne({ id: params.id, ...visible(req) });
      if (!found) throw notFound('Not found.');
      const [one] = await describe([found]);
      const kind = found.subjectKind;
      const subject = [kind, found.subjectId] as const;
      // Everyone who works on safety can read a case, the person themself too.
      if (body.outcome === 'case_opened' && kind === 'staff')
        throw new ApiError(
          409,
          'NOT_A_CASE',
          'Take this up with them directly. Cases can be read by the whole safety team.',
        );
      const number = body.outcome === 'case_opened' ? await nextCaseNumber() : null;
      await act(
        req,
        `Looked at warning signs: ${RISK_OUTCOMES[body.outcome]}`,
        `${one!.subject.name}, score ${found.score}`,
        async (session) => {
          const made =
            number &&
            kind !== 'staff' &&
            (await openCase(
              number,
              {
                kind: 'fraud',
                title: `Warning signs: ${one!.subject.name}`.slice(0, 120),
                summary:
                  `${one!.signs.map((s) => `${s.label}: ${s.count} ${s.counts} in ${s.days} days`).join('. ')}. ${body.reason}`.slice(
                    0,
                    1000,
                  ),
                subjectKind: kind,
                subjectId: found.subjectId,
                priority: one!.level === 'high' ? 'high' : 'normal',
              },
              user,
              session,
            ));
          const { matchedCount } = await RiskAssessment.updateOne(
            { id: found.id, outcome: { $exists: false } },
            {
              $set: {
                outcome: body.outcome,
                note: body.reason,
                reviewedBy: user.id,
                reviewedAt: new Date(),
                ...(made && { caseId: made.id }),
              },
            },
            { session },
          );
          if (!matchedCount) throw new ApiError(409, 'ALREADY_DONE', 'Someone has already looked at this.');
        },
        {
          subject,
          reason: body.reason,
          after: { outcome: body.outcome, score: found.score, signs: found.signs },
        },
      );
      return { ok: true as const };
    },
  });

  api.route({
    tag: 'Admin: businesses',
    security: 'admin',
    use: requireSection('businesses'),
    method: 'get',
    path: '/v1/admin/businesses/:id/prices',
    summary: 'Every change this shop made to a price, newest first, and who made it',
    params: id,
    response: priceHistory,
    handler: ({ params }) => pricesOf({ businessId: params.id }),
  });
}
