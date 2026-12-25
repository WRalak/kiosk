import { ADMIN_SECTIONS, COUNTRY_CODES, REQUIRED_DOCUMENTS, type DocumentType } from '@kiosk/shared-types';
import {
  adminSetUpBody,
  adminSetUpResponse,
  adminWays,
  adminSignInBody,
  adminSignInResponse,
  adminMe,
  type adminUser,
  applicationsQuery,
  applicationsResponse,
  decisionBody,
  decisionResponse,
  objectId,
  okResponse,
} from '@kiosk/validation';
import { maskPhone } from '@kiosk/utilities';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, checkSection, guards } from '../middleware/auth';
import { Incident } from '../models/ops';
import { AdminSession, Approval, type AdminUserDoc } from '../models/admin';
import { Account, RoleGrant } from '../models/identity';
import { Business, Rider } from '../models/marketplace';
import { adminSetUp, adminSignIn } from '../services/admin-auth';
import { decide } from '../services/applications';
import { countryNow } from '../country';
import { Zone } from '../models/commerce';
import { centreOf } from '../services/zones';
import { audit } from '../services/audit';
import { accessOf, type Access } from '../services/permissions';

const toUser = (u: AdminUserDoc, access: Access): z.input<typeof adminUser> => ({
  id: String(u.id),
  email: u.email,
  name: u.name,
  role: u.role,
  sections: [...access.sections],
  powers: [...access.powers],
  countries: u.role === 'super_admin' ? [...COUNTRY_CODES] : u.countries,
});
const sectionFor = (role: 'business' | 'rider') => (role === 'business' ? 'approvals' : 'riders');

export function adminRoutes(api: Api, deps: Deps): void {
  const { service, adminSignedIn } = guards(deps);
  const common = { tag: 'Admin', security: 'admin' } as const;

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/auth/sign-in',
    summary: 'Staff sign-in: email, password and authenticator code',
    use: [service],
    body: adminSignInBody,
    response: adminSignInResponse,
    handler: async ({ body }, req) => {
      const { token, expiresAt, user } = await adminSignIn(deps, body, req.ip);
      return { token, expiresAt: expiresAt.toISOString(), user: toUser(user, await accessOf(user.role)) };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/auth/ways',
    summary: 'Whether signing in needs an authenticator code. It always does outside development.',
    use: [service],
    response: adminWays,
    handler: () => Promise.resolve({ code: !deps.env.ADMIN_SKIP_CODE }),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/auth/set-up',
    summary:
      'A new authenticator key, only for someone who has never signed in with the password they were given',
    use: [service],
    body: adminSetUpBody,
    response: adminSetUpResponse,
    handler: ({ body }, req) => adminSetUp(deps, body, req.ip),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/auth/sign-out',
    summary: 'End this staff session',
    use: adminSignedIn,
    response: okResponse,
    handler: async (_input, req) => {
      const { user, tokenHash } = adminOf(req);
      await AdminSession.deleteOne({ tokenHash });
      await audit({
        actor: user.email,
        actorRole: user.role,
        action: 'Signed out',
        target: 'admin console',
        ip: req.ip,
        outcome: 'ok',
      });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/me',
    summary: 'The signed-in staff member',
    use: adminSignedIn,
    response: adminMe,
    handler: async (_input, req) => ({
      ...toUser(adminOf(req).user, adminOf(req).access),
      country: countryNow(),
      alerts: await Incident.count({
        open: true,
        section: { $in: [...adminOf(req).access.sections] },
      }),
      requests: await Approval.count({ status: 'waiting', expiresAt: { $gt: new Date() } }),
      zones: (await Zone.find().sort({ city: 1, estate: 1 })).map((z) => {
        const [lng, lat] = centreOf(z);
        return { estate: z.estate, lng: lng!, lat: lat! };
      }),
    }),
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/open/:section',
    summary: 'Checks one section for pages that load no data of their own. A refusal is audited.',
    use: adminSignedIn,
    params: z.object({ section: z.enum(ADMIN_SECTIONS) }),
    response: okResponse,
    handler: async ({ params }, req) => {
      await checkSection(req, params.section);
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/applications',
    summary: 'Business or rider applications, oldest first',
    use: adminSignedIn,
    query: applicationsQuery,
    response: applicationsResponse,
    handler: async ({ query }, req) => {
      await checkSection(req, sectionFor(query.role));
      const grants = await RoleGrant.find(query).sort({ updatedAt: 1 }).limit(200);
      const [accounts, businesses, riders] = await Promise.all([
        Account.find({ id: { $in: grants.map((g) => g.accountId) } }),
        Business.find({ id: { $in: grants.flatMap((g) => g.businessId ?? []) } }),
        Rider.find({ id: { $in: grants.flatMap((g) => g.riderId ?? []) } }),
      ]);
      return {
        applications: grants.map((g) => {
          const account = accounts.find((a) => a.id === g.accountId);
          const business = businesses.find((b) => b.id === g.businessId);
          const rider = riders.find((r) => r.id === g.riderId);
          const sent = (business ?? rider)?.documents.map((d) => d.type as DocumentType) ?? [];
          const needed: readonly DocumentType[] =
            REQUIRED_DOCUMENTS[business ? 'business' : rider?.vehicle === 'bicycle' ? 'bicycle' : 'rider'];
          return {
            id: String(g.id),
            subjectId: String(g.businessId ?? g.riderId),
            documents: sent,
            missing: needed.filter((t) => !sent.includes(t)),
            note: g.note ?? null,
            role: query.role,
            status: g.status,
            submittedAt: g.updatedAt.toISOString(),
            applicant: { name: account?.name ?? '', phone: maskPhone(account?.phone) },
            business: business
              ? {
                  ...business,
                  till: `${business.tillKind === 'paybill' ? 'Paybill' : 'Till'} ${business.till}`,
                }
              : null,
            rider: rider
              ? { vehicle: rider.vehicle, plate: rider.plate ?? null, estate: rider.estate }
              : null,
          };
        }),
      };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/applications/:id/decision',
    summary: 'Approve or reject an application',
    use: adminSignedIn,
    params: z.object({ id: objectId }),
    body: decisionBody,
    response: decisionResponse,
    handler: async ({ params, body }, req) => {
      const { user } = adminOf(req);
      const grant = await RoleGrant.findById(params.id);
      if (!grant || grant.role === 'customer') throw notFound('Application not found.');
      await checkSection(req, sectionFor(grant.role));
      const status = await decide(deps, params.id, body, user.id, (target, session) =>
        audit(
          {
            actor: user.email,
            actorRole: user.role,
            action: `${body.decision === 'approve' ? 'Approved' : 'Rejected'} ${grant.role} application`,
            target,
            ip: req.ip,
            outcome: 'ok',
            subject: [grant.role as 'business' | 'rider', grant.businessId ?? grant.riderId ?? ''],
            before: { status: grant.status },
            after: { status: body.decision === 'approve' ? 'approved' : 'rejected' },
            ...(body.decision === 'reject' && { reason: body.note }),
          },
          session,
        ),
      );
      return { id: params.id, status };
    },
  });
}
