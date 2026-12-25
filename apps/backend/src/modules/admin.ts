import { ADMIN_SECTIONS, COUNTRY_CODES, REQUIRED_DOCUMENTS, type DocumentType } from '@kiosk/shared-types';
import {
  adminSetUpBody,
  adminSetUpResponse,
  adminWays,
  adminSignInBody,
  adminSignInResponse,
  adminMe,
  forgotBody,
  joinBody,
  joinInfo,
  keyResponse,
  linkBody,
  refreshAdminResponse,
  resetBody,
  resetInfo,
  type adminUser,
  applicationsQuery,
  applicationsResponse,
  decisionBody,
  decisionResponse,
  objectId,
  okResponse,
} from '@kiosk/validation';
import { maskPhone } from '@kiosk/utilities';
import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../app';
import { notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, bearer, checkSection, guards, wherefrom, whoDid } from '../middleware/auth';
import { AdminSession, Approval, type AdminUserDoc } from '../models/admin';
import { Account, RoleGrant } from '../models/identity';
import { Business, Rider } from '../models/marketplace';
import { categoryRows, toInfo } from '../services/categories';
import { adminSetUp, adminSignIn, changeKey } from '../services/admin-auth';
import { forgot, invitationOf, join, reset, resetOf } from '../services/admin-links';
import { consume } from '../services/rate-limit';
import { decide } from '../services/applications';
import { countryNow } from '../country';
import { Zone } from '../models/commerce';
import { problemsLately } from '../services/now';
import { centreOf } from '../services/zones';
import { audit } from '../services/audit';
import { accessOf, dashboardOf, roleNames, type Access } from '../services/permissions';

const toUser = async (u: AdminUserDoc, access: Access): Promise<z.input<typeof adminUser>> => ({
  id: String(u.id),
  email: u.email,
  name: u.name,
  role: u.role,
  roleName: (await roleNames())(u.role),
  phone: u.phone ?? null,
  sections: [...access.sections],
  manage: [...access.manage],
  powers: [...access.powers],
  without: [...access.without],
  dashboard: await dashboardOf(u.role),
  countries: u.role === 'super_admin' ? [...COUNTRY_CODES] : u.countries,
});
/** Links can't be guessed. This only stops one address from keeping the server busy. */
const linkLimit = (req: Request) => consume(`admin-link:${req.ip ?? 'unknown'}`, 60, 900);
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
      const { token, expiresAt, user } = await adminSignIn(deps, body, wherefrom(req));
      return {
        token,
        expiresAt: expiresAt.toISOString(),
        user: await toUser(user, await accessOf(user.role)),
      };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/admin/auth/ways',
    summary: 'Whether signing in needs an authenticator code. It always does outside development.',
    use: [service],
    response: adminWays,
    handler: () => Promise.resolve({ code: !deps.env.ADMIN_SKIP_CODE, email: Boolean(deps.mail) }),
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
    handler: ({ body }, req) => adminSetUp(deps, body, wherefrom(req)),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/auth/sign-out',
    summary: 'End this staff session',
    use: adminSignedIn,
    response: okResponse,
    handler: async (_input, req) => {
      await AdminSession.deleteOne({ id: adminOf(req).sessionId });
      await audit({ ...whoDid(req), action: 'Signed out', target: 'admin console', outcome: 'ok' });
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/admin/auth/refresh',
    summary:
      'A new key for this sign-in. The old one stops within two minutes, and using it later ends the sign-in.',
    use: [service],
    response: refreshAdminResponse,
    handler: (_input, req) => changeKey(deps.vault, bearer(req), wherefrom(req)),
  });

  // Links from an invitation or a password reset. Whoever has one is not signed in yet.
  const links = { ...common, method: 'post' as const, use: [service] };
  api.route({
    ...links,
    path: '/v1/admin/auth/invitation',
    summary: 'Who an invitation is for',
    body: linkBody,
    response: joinInfo,
    handler: async ({ body }, req) => {
      await linkLimit(req);
      return invitationOf(deps, body.token);
    },
  });
  api.route({
    ...links,
    path: '/v1/admin/auth/join',
    summary: 'Accept an invitation with a password. The answer is the authenticator key, shown once.',
    body: joinBody,
    response: keyResponse,
    handler: async ({ body }, req) => {
      await linkLimit(req);
      return join(deps, body, wherefrom(req));
    },
  });
  api.route({
    ...links,
    path: '/v1/admin/auth/forgot',
    summary: 'Emails a link for a new password, if that address is staff. The answer is the same either way.',
    body: forgotBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await linkLimit(req);
      await forgot(deps, body.email, wherefrom(req));
      return { ok: true as const };
    },
  });
  api.route({
    ...links,
    path: '/v1/admin/auth/reset-link',
    summary: 'What a password link asks for',
    body: linkBody,
    response: resetInfo,
    handler: async ({ body }, req) => {
      await linkLimit(req);
      return resetOf(deps, body.token);
    },
  });
  api.route({
    ...links,
    path: '/v1/admin/auth/reset',
    summary: 'Choose a new password with a link, and an authenticator code unless the link replaces that too',
    body: resetBody,
    response: keyResponse,
    handler: async ({ body }, req) => {
      await linkLimit(req);
      return reset(deps, body, wherefrom(req));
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
      ...(await toUser(adminOf(req).user, adminOf(req).access)),
      country: countryNow(),
      alerts: (await problemsLately()).filter((p) => adminOf(req).access.sections.includes(p.section)).length,
      requests: await Approval.count({ status: 'waiting', expiresAt: { $gt: new Date() } }),
      zones: (await Zone.find().sort({ city: 1, estate: 1 })).map((z) => {
        const [lng, lat] = centreOf(z);
        return { estate: z.estate, region: z.region, lng: lng!, lat: lat! };
      }),
      categories: (await categoryRows()).map(toInfo),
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
            ...whoDid(req),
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
