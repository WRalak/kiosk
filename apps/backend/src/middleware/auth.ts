import { STAFF_ACCESS, type AdminSection, type Role, type StaffPermission } from '@kiosk/shared-types';
import { countryOfPhone, HOME_COUNTRY } from '@kiosk/shared-types';
import type { Request, RequestHandler } from 'express';
import type { Deps } from '../app';
import { ApiError, forbidden, unauthenticated } from '../http/errors';
import { kindOf } from '../http/route';
import { AdminUser, type AdminUserDoc } from '../models/admin';
import { Account, Session, type AccountDoc } from '../models/identity';
import { openRole, stopped, type StaffContext } from '../services/accounts';
import { acrossCountries, actAs, countryNow, enterCountry } from '../country';
import { notOpen, openCountries } from '../services/countries';
import { adminSession } from '../services/admin-auth';
import { audit } from '../services/audit';
import { accessOf, type Access } from '../services/permissions';
import { safeEqual } from '../services/crypto';

export interface AuthContext {
  account: AccountDoc;
  sessionId: string;
  activeRole: Role;
  /** The one app this session belongs to, if it was started in one. */
  app?: Role;
  pushToken?: string;
  staff?: StaffContext;
  riderId?: string;
}

// Kept off the request object, so nothing sent by a client can be mistaken for it.
const contexts = new WeakMap<Request, AuthContext>();
const admins = new WeakMap<Request, { user: AdminUserDoc; sessionId: string; access: Access }>();

export function bearer(req: Request): string {
  const match = /^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization ?? '');
  if (!match) throw unauthenticated();
  return match[1]!;
}

export function auth(req: Request): AuthContext {
  const context = contexts.get(req);
  if (!context) throw unauthenticated();
  return context;
}

export const maybeAuth = (req: Request): AuthContext | undefined => contexts.get(req);

/** Only for routes behind requireStaff. */
export function staffOf(req: Request): StaffContext {
  const { staff } = auth(req);
  if (!staff) throw forbidden();
  return staff;
}

export function adminOf(req: Request) {
  const admin = admins.get(req);
  if (!admin) throw unauthenticated();
  return admin;
}

export const held = () =>
  new ApiError(
    403,
    'ACCOUNT_RESTRICTED',
    'KIOSK has restricted this account. If you think that’s a mistake, ask us to look at it again.',
  );

export function guards({ env, vault }: Deps) {
  /** `evenIfHeld` lets in somebody KIOSK has stopped, only so that they can ask why. */
  const sessionOf =
    (evenIfHeld: boolean): RequestHandler =>
    async (req, _res, next) => {
      const session = await Session.findOne({
        tokenHash: vault.hash('session', bearer(req)),
        accessExpiresAt: { $gt: new Date() },
        expiresAt: { $gt: new Date() },
      });
      const account = session && (await acrossCountries(() => Account.findById(session.accountId).exec()));
      if (!account || account.deletion) throw unauthenticated();
      if (!evenIfHeld && stopped(account, 'everything')) throw held();
      // An account belongs to the country of its number, whatever the app says.
      const country = countryOfPhone(account.phone) ?? HOME_COUNTRY;
      if (!(await openCountries()).includes(country)) throw notOpen(country);
      enterCountry(country);
      actAs(session.activeRole, account.id);
      // The phone has its new keys, so the ones before them are finished.
      if (!session.used) await Session.updateOne({ id: session.id }, { $set: { used: true } });
      const { id: sessionId, activeRole, app, pushToken } = session;
      contexts.set(req, {
        account,
        sessionId,
        activeRole,
        ...(app && { app }),
        ...(pushToken && { pushToken }),
      });
      next();
    };
  const signedIn = sessionOf(false);
  const evenHeld = sessionOf(true);

  /** For public routes that differ slightly when signed in. A bad token is treated as a guest. */
  const optionalSession: RequestHandler = async (req, res, next) => {
    if (!req.headers.authorization) return next();
    try {
      await signedIn(req, res, () => undefined);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
    }
    next();
  };

  /** Valid session → active role matches the route → the role is still approved, checked every request. */
  const requireRole = (role: Role): RequestHandler[] => [
    signedIn,
    async (req, _res, next) => {
      const context = auth(req);
      if (context.activeRole !== role)
        throw new ApiError(403, 'WRONG_ROLE', `Switch to your ${role} role to open this.`);
      Object.assign(context, await openRole(context.account.id, role));
      next();
    },
  ];

  const requireStaff = (permission?: StaffPermission): RequestHandler[] => [
    ...requireRole('business'),
    (req, _res, next) => {
      if (permission && !STAFF_ACCESS[staffOf(req).staffRole].includes(permission)) throw forbidden();
      next();
    },
  ];

  /** Admin routes accept calls only from the admin console's own server. */
  const service: RequestHandler = (req, _res, next) => {
    if (!safeEqual(req.get('x-service-token') ?? '', env.ADMIN_SERVICE_TOKEN)) throw unauthenticated();
    next();
  };

  const adminSignedIn: RequestHandler[] = [
    service,
    async (req, _res, next) => {
      const session = await adminSession(vault, bearer(req), wherefrom(req));
      const user = session && (await AdminUser.findById(session.adminUserId));
      if (!user?.active) throw unauthenticated();
      if (user.role !== 'super_admin' && !user.countries.includes(countryNow()))
        throw forbidden('You don’t work in that country.');
      const access = await accessOf(user.role);
      admins.set(req, { user, sessionId: session!.id, access });
      actAs('staff', user.id);
      const kind = kindOf(req);
      if (kind !== 'view' && kind !== 'own' && access.without.includes(kind)) {
        await audit({
          ...whoDid(req),
          action: `Tried to ${kind} something`,
          target: `${req.method} ${req.path}`,
          outcome: 'denied',
        });
        throw forbidden(`Your role can’t ${kind} records.`);
      }
      next();
    },
  ];

  /** Opening the part for a GET, and being allowed to change it for anything else, unless it says that it only looks. */
  const requireSection = (section: AdminSection, need?: Need): RequestHandler[] => [
    ...adminSignedIn,
    async (req, _res, next) => {
      await checkSection(req, section, need);
      next();
    },
  ];

  return {
    signedIn,
    evenHeld,
    optionalSession,
    requireRole,
    requireStaff,
    service,
    adminSignedIn,
    requireSection,
  };
}

type Need = 'view' | 'manage';
/** Throws 403 and writes the refusal to the audit log. */
export async function checkSection(
  req: Request,
  section: AdminSection,
  need: Need = req.method === 'GET' ? 'view' : 'manage',
): Promise<void> {
  const { access } = adminOf(req);
  const opens = access.sections.includes(section);
  if (opens && (need === 'view' || access.manage.includes(section))) return;
  await audit({
    ...whoDid(req),
    action: `Tried to ${opens ? 'change' : 'open'} ${section}`,
    target: section,
    outcome: 'denied',
  });
  throw forbidden(opens ? 'Your role can look at this but not change it.' : 'Your role can’t open this.');
}

/** The address and browser a request came from. */
export const wherefrom = (req: Request) => ({ ip: req.ip, agent: req.get('user-agent')?.slice(0, 300) });
export type Wherefrom = ReturnType<typeof wherefrom>;
/** Who an audit entry is by, and from where. */
export const whoDid = (req: Request) => {
  const { user, sessionId } = adminOf(req);
  return { actor: user.email, actorRole: user.role, actorId: user.id, sessionId, ...wherefrom(req) };
};
