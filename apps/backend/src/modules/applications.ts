import { APPLICATION_STATUSES, type Applicant, type ApplicationStatus } from '@kiosk/shared-types';
import {
  adminApplication,
  applicationActBody,
  applicationActResponse,
  applicationDocumentBody,
  applicationsQuery,
  applicationsResponse,
  linkResponse,
  objectId,
  type ApplicationAct,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { Account } from '../models/identity';
import { Application, type ApplicationDoc } from '../models/registration';
import { decide } from '../services/applications';
import {
  applicationCounts,
  applicationDetail,
  applicationRows,
  documentOf,
  SECTION_FOR,
  SENT,
  WAITING,
} from '../services/registration-view';
import { like, may, needPower, PAGE, paging, phoneLike, record } from './console';

const POWER = { business: 'verify_businesses', rider: 'verify_riders' } as const;
const AFTERWARDS: ApplicationAct['do'][] = ['suspend', 'reactivate', 'deactivate'];

/** Businesses' and riders' registrations, for staff. */
export function applicationRoutes(api: Api, deps: Deps): void {
  const { adminSignedIn } = guards(deps);
  const common = { tag: 'Admin: applications', security: 'admin', use: adminSignedIn } as const;
  const id = z.object({ id: objectId });

  /** One registration, for staff who can open that part of the console. A draft is nobody's business yet. */
  const opened = async (req: Request, applicationId: string): Promise<ApplicationDoc> => {
    const a = await Application.findById(applicationId);
    if (!a?.submittedAt || a.status === 'draft') throw notFound('Application not found.');
    await checkSection(req, SECTION_FOR[a.role]);
    return a;
  };

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/applications',
    summary: 'Business or rider registrations: the ones that wait, all of them, or one status',
    query: applicationsQuery,
    response: applicationsResponse,
    handler: async ({ query: { role, view, q, page } }, req) => {
      await checkSection(req, SECTION_FOR[role]);
      const one = APPLICATION_STATUSES.find((s) => s === view && s !== 'draft');
      const match = {
        role,
        ...SENT,
        ...(view === 'waiting' ? WAITING : one ? { status: one as ApplicationStatus } : {}),
        ...(q && {
          $or: [
            { reference: like(q) },
            // From a business's or rider's own page.
            { businessId: q },
            { riderId: q },
            { 'form.name': like(q) },
            { 'form.legalName': like(q) },
            { 'form.estate': like(q) },
            {
              accountId: {
                $in: (
                  await Account.find({ $or: [{ name: like(q) }, { phone: phoneLike(q) }] }).limit(100)
                ).map((p) => p.id),
              },
            },
          ],
        }),
      };
      const { skip, limit } = paging(page);
      const [found, total, counts] = await Promise.all([
        // Whoever has waited longest comes first. Anything else is newest first.
        Application.find(match)
          .sort(view === 'waiting' ? { submittedAt: 1 } : { updatedAt: -1 })
          .skip(skip)
          .limit(limit),
        Application.count(match),
        applicationCounts(role),
      ]);
      return { rows: await applicationRows(found), total, page, pageSize: PAGE, counts };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/applications/:id',
    summary:
      'One registration: its details with the private ones hidden, what to look at, and its whole history',
    params: id,
    response: adminApplication,
    handler: async ({ params }, req) => applicationDetail(deps.vault, await opened(req, params.id)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/applications/:id/act',
    summary: 'Start a review, ask for more, approve or reject; later suspend, reactivate or deactivate',
    params: id,
    body: applicationActBody,
    response: applicationActResponse,
    handler: async ({ params, body }, req) => {
      const a = await opened(req, params.id);
      await needPower(req, AFTERWARDS.includes(body.do) ? 'suspend' : POWER[a.role as Applicant]);
      const { user } = adminOf(req);
      const status = await decide(
        deps,
        a.id,
        body,
        { id: user.id, email: user.email, phone: user.phone, tills: may(req, 'tills') },
        ({ action, target, app, to }, session) =>
          record(req, action, target, session, {
            subject: [app.role, app.businessId ?? app.riderId ?? ''],
            before: { status: app.status },
            after: {
              status: to,
              ...(body.do === 'approve' && { checked: body.checked }),
              ...(body.do === 'ask' && { asked: body.asked }),
            },
            ...('note' in body && { reason: body.note }),
          }),
      );
      return { id: a.id, status };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/applications/:id/document',
    kind: 'view',
    summary: 'A link to one of its documents that stops working after five minutes',
    params: id,
    body: applicationDocumentBody,
    response: linkResponse,
    handler: async ({ params, body }, req) => {
      const a = await opened(req, params.id);
      await needPower(req, POWER[a.role as Applicant]);
      const found = await documentOf(a, body.type);
      if (!found) throw notFound('That document hasn’t been sent.');
      await record(
        req,
        `Viewed a ${body.type.replaceAll('_', ' ')}`,
        `${a.role} application ${a.reference}`,
        undefined,
        {
          subject: [a.role, a.businessId ?? a.riderId ?? ''],
          sensitive: true,
        },
      );
      return { url: await deps.storage.getUrl(found.fileKey) };
    },
  });
}
