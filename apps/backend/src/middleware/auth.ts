import {
  ADMIN_ACCESS,
  STAFF_ACCESS,
  type AdminSection,
  type Role,
  type StaffPermission,
} from '@kiosk/shared-types';
import { countryOfPhone, HOME_COUNTRY } from '@kiosk/shared-types';
import type { Request, RequestHandler } from 'express';
import type { Types } from 'mongoose';
import type { Deps } from '../app';
import { ApiError, forbidden, unauthenticated } from '../http/errors';
import { AdminSession, AdminUser, type AdminUserDoc } from '../models/admin';
import { Account, Session, type AccountDoc } from '../models/identity';
import { openRole, type StaffContext } from '../services/accounts';
import { acrossCountries, countryNow, enterCountry } from '../country';
import { notOpen, openCountries } from '../services/countries';
import { audit } from '../services/audit';
import { safeEqual } from '../services/crypto';

export interface AuthContext {
  account: AccountDoc;
  sessionId: Types.ObjectId;
  activeRole: Role;
  /** The one app this session belongs to, if it was started in one. */
  app?: Role;
  pushToken?: string;
  staff?: StaffContext;
  riderId?: Types.ObjectId;
}

// Kept off the request object, so nothing sent by a client can be mistaken for it.
const contexts = new WeakMap<Request, AuthContext>();
const admins = new WeakMap<Request, { user: AdminUserDoc; tokenHash: string }>();

function bearer(req: Request): string {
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

export function guards({ env, vault }: Deps) {
  const signedIn: RequestHandler = async (req, _res, next) => {
    const session = await Session.findOne({
      tokenHash: vault.hash('session', bearer(req)),
      accessExpiresAt: { $gt: new Date() },
      expiresAt: { $gt: new Date() },
    });
    const account = session && (await acrossCountries(() => Account.findById(session.accountId).exec()));
    if (!account || account.deletion) throw unauthenticated();
    // An account belongs to the country of its number, whatever the app says.
    const country = countryOfPhone(account.phone) ?? HOME_COUNTRY;
    if (!(await openCountries()).includes(country)) throw notOpen(country);
    enterCountry(country);
    // The phone has its new keys, so the ones before them are finished.
    if (!session.used) await Session.updateOne({ _id: session._id }, { $set: { used: true } });
    const { _id: sessionId, activeRole, app, pushToken } = session;
    contexts.set(req, {
      account,
      sessionId,
      activeRole,
      ...(app && { app }),
      ...(pushToken && { pushToken }),
    });
    next();
  };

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
      Object.assign(context, await openRole(context.account._id, role));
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
      const tokenHash = vault.hash('admin-session', bearer(req));
      const session = await AdminSession.findOne({ tokenHash, expiresAt: { $gt: new Date() } });
      const user = session && (await AdminUser.findById(session.adminUserId));
      if (!user?.active) throw unauthenticated();
      if (user.role !== 'super_admin' && !user.countries.includes(countryNow()))
        throw forbidden('You don’t work in that country.');
      admins.set(req, { user, tokenHash });
      next();
    },
  ];

  const requireSection = (section: AdminSection): RequestHandler[] => [
    ...adminSignedIn,
    async (req, _res, next) => {
      await checkSection(req, section);
      next();
    },
  ];

  return { signedIn, optionalSession, requireRole, requireStaff, service, adminSignedIn, requireSection };
}

/** Throws 403 and writes the refusal to the audit log. */
export async function checkSection(req: Request, section: AdminSection): Promise<void> {
  const { user } = adminOf(req);
  if (ADMIN_ACCESS[user.role].includes(section)) return;
  await audit({
    actor: user.email,
    actorRole: user.role,
    action: `Tried to open ${section}`,
    target: section,
    ip: req.ip,
    outcome: 'denied',
  });
  throw forbidden('Your role can’t open this.');
}
