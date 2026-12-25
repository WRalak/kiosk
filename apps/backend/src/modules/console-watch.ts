import { RISK_KINDS, RISK_OUTCOMES, type AdminSection } from '@kiosk/shared-types';
import {
  adminContacts,
  adminFlow,
  adminLinks,
  adminRisks,
  objectId,
  reviewRiskBody,
  risksQuery,
  contactBody,
  contactsQuery,
  okResponse,
} from '@kiosk/validation';
import { z } from 'zod';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { AdminUser } from '../models/admin';
import { RiskEvent } from '../models/recipients';
import { Contact } from '../models/care';
import { Account } from '../models/identity';
import { Rider, Staff } from '../models/marketplace';
import { CONTACTED } from '../services/story';
import { orderFlow, sharedDetails } from '../services/watch';
import { recipientWatch } from '../services/recipient-watch';
import { act, needPower } from './console';

const SECTION = { customer: 'customers', business: 'businesses', rider: 'riders' } as const satisfies Record<
  string,
  AdminSection
>;

/** Where orders get stuck, records that share a detail, and what staff said to people. */
export function consoleWatchRoutes(api: Api, deps: Deps): void {
  const { requireSection, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: insight', security: 'admin' } as const;

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/flow',
    summary:
      'Where unfinished orders are and for how long, why orders ended early, and who is far from the middle',
    use: requireSection('orders'),
    response: adminFlow,
    handler: () => orderFlow(),
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/links',
    summary:
      'Shops, riders and people that share a Till, a tax number, a plate or a phone. A question, not proof.',
    use: requireSection('safety'),
    response: adminLinks,
    handler: async () => ({ links: await sharedDetails(deps) }),
  });

  // ---- Orders for other people ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/risks',
    summary: 'Orders for other people that may need a look, and unusual patterns. A question, not proof.',
    use: requireSection('safety'),
    query: risksQuery,
    response: adminRisks,
    handler: async ({ query }) => {
      const found = await recipientWatch(query.view);
      const staff = await AdminUser.find({ id: { $in: found.events.flatMap((e) => e.reviewedBy ?? []) } });
      return {
        ...found,
        events: found.events.map((e) => ({
          ...e,
          reviewedBy: staff.find((s) => s.id === e.reviewedBy)?.name ?? null,
        })),
      };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/risks/:id',
    summary: 'Write down what you found. It changes nothing for the customer.',
    use: requireSection('safety'),
    params: z.object({ id: objectId }),
    body: reviewRiskBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'safety');
      const event = await RiskEvent.findById(params.id);
      if (!event) throw notFound('Not found.');
      await act(
        req,
        `Looked at a warning: ${RISK_KINDS[event.kind].label}`,
        RISK_OUTCOMES[body.outcome],
        async (session) => {
          const { matchedCount } = await RiskEvent.updateOne(
            { id: event.id, outcome: { $exists: false } },
            {
              $set: {
                outcome: body.outcome,
                note: body.reason,
                reviewedBy: adminOf(req).user.id,
                reviewedAt: new Date(),
              },
            },
            { session },
          );
          if (!matchedCount) throw new ApiError(409, 'ALREADY_DONE', 'Someone has already looked at this.');
        },
        {
          subject: event.orderId ? ['order', event.orderId] : ['customer', event.accountId],
          reason: body.reason,
          after: { outcome: body.outcome },
        },
      );
      return { ok: true as const };
    },
  });

  // ---- Contact with one person ----
  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/contacts',
    summary: 'When staff called or wrote to a customer, a shop or a rider, and how it went',
    use: adminSignedIn,
    query: contactsQuery,
    response: adminContacts,
    handler: async ({ query }, req) => {
      await checkSection(req, SECTION[query.kind]);
      const found = await Contact.find({ subjectKind: query.kind, subjectId: query.id })
        .sort({ at: -1 })
        .limit(50);
      return {
        rows: found.map((c) => ({
          at: c.at.toISOString(),
          by: c.by,
          channel: c.channel,
          outcome: c.outcome,
          note: c.note,
        })),
      };
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/contacts',
    kind: 'create',
    summary: 'Note that you called or wrote to someone, so nobody asks them twice',
    use: adminSignedIn,
    body: contactBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await checkSection(req, SECTION[body.kind]);
      const accountId =
        body.kind === 'customer'
          ? body.id
          : body.kind === 'rider'
            ? (await Rider.findById(body.id))?.accountId
            : (await Staff.findOne({ businessId: body.id, staffRole: 'owner' }))?.accountId;
      if (!accountId || !(await Account.exists({ id: accountId, deletion: { $exists: false } })))
        throw notFound('Not found.');
      const { kind, id, ...rest } = body;
      await act(
        req,
        CONTACTED,
        id,
        (session) =>
          Contact.create(
            { ...rest, subjectKind: kind, subjectId: id, accountId, by: adminOf(req).user.name },
            { session },
          ),
        // What was said stays with the person's own record, which goes when they do.
        { subject: [kind, id], after: { channel: body.channel, outcome: body.outcome } },
      );
      return { ok: true as const };
    },
  });
}
