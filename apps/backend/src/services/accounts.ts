import { ACCESS_MINUTES, CLOSED_ORDER_STATUSES, ROLES, STAFF_ACCESS, type Role } from '@kiosk/shared-types';
import type { Me } from '@kiosk/validation';
import mongoose, { type QueryFilter, type Types } from 'mongoose';
import type { Deps } from '../app';
import { ApiError, forbidden, unauthenticated } from '../http/errors';
import { Account, RoleGrant, Session, type AccountDoc, type SessionDoc } from '../models/identity';
import { Payout } from '../models/finance';
import { Address, Favourite } from '../models/commerce';
import { Business, Order, Rider, Staff } from '../models/marketplace';
import { audit } from './audit';
import { newToken } from './crypto';
import { sessionRoom } from './tracking';

const DAY = 86_400_000;
const SESSION_DAYS = 30;
const PURGE_DAYS = 30;

/** Finds the account for a verified number, or creates one with the customer role only. */
export async function findOrCreateAccount(phone: string): Promise<{ account: AccountDoc; isNew: boolean }> {
  const existing = await Account.findOne({ phone });
  if (existing) return { account: existing, isNew: false };
  try {
    const account = await mongoose.connection.transaction(async (session) => {
      const [created] = await Account.create([{ phone, activeRole: 'customer' }], { session });
      await RoleGrant.create([{ accountId: created!._id, role: 'customer', status: 'approved' }], {
        session,
      });
      return created!;
    });
    return { account, isNew: true };
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    return { account: (await Account.findOne({ phone }).orFail()) as AccountDoc, isNew: false };
  }
}

export interface StaffContext {
  businessId: Types.ObjectId;
  staffRole: keyof typeof STAFF_ACCESS;
}

/**
 * The staff record is the authority for a business role: deactivating someone, or changing what
 * they may do, takes effect on their next request.
 */
export async function openRole(
  accountId: Types.ObjectId,
  role: Role,
): Promise<{ staff?: StaffContext; riderId?: Types.ObjectId }> {
  const grant = await RoleGrant.findOne({ accountId, role });
  if (grant?.status !== 'approved')
    throw grant?.status === 'pending'
      ? new ApiError(403, 'ROLE_PENDING', 'KIOSK is still reviewing this application.')
      : new ApiError(403, 'ROLE_NOT_APPROVED', 'This role isn’t open on your account.');
  if (role === 'business') {
    const staff =
      grant.businessId && (await Staff.findOne({ accountId, businessId: grant.businessId, active: true }));
    if (!staff) throw forbidden('You’re no longer on this business’s staff.');
    return { staff: { businessId: staff.businessId, staffRole: staff.staffRole } };
  }
  if (role === 'rider') {
    if (!grant.riderId) throw forbidden();
    return { riderId: grant.riderId };
  }
  return {};
}

export async function createSession(deps: Deps, account: AccountDoc, from: { device?: string; app?: Role }) {
  // One app has one role, open or not: requireRole decides on every request. Anywhere else, the last role
  // used is opened, unless it has since been closed.
  const activeRole =
    from.app ??
    (await openRole(account._id, account.activeRole).then(
      () => account.activeRole,
      () => 'customer' as const,
    ));
  const { keys, hashes } = newKeys(deps);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
  await Session.create({
    ...hashes,
    accountId: account._id,
    activeRole,
    expiresAt,
    ...from,
  });
  return { ...keys, expiresAt, activeRole };
}

function newKeys({ vault }: Deps) {
  const keys = { token: newToken(), refreshToken: newToken() };
  const hashes = {
    tokenHash: vault.hash('session', keys.token),
    refreshHash: vault.hash('refresh', keys.refreshToken),
    accessExpiresAt: new Date(Date.now() + ACCESS_MINUTES * 60_000),
  };
  return { keys, hashes };
}

/**
 * Swaps a refresh key for a new pair. The 30 days since signing in don't start again.
 *
 * On a weak network the answer can be lost, and the phone asks again with the same key. That is allowed until
 * the new pair is used. After that, an old key can only be a copy, so whoever holds either is signed out.
 */
export async function refreshSession(deps: Deps, refreshToken: string) {
  const old = deps.vault.hash('refresh', refreshToken);
  const { keys, hashes } = newKeys(deps);
  const live = { expiresAt: { $gt: new Date() } };
  const swap = [
    {
      $set: {
        ...hashes,
        parentHash: old,
        used: false,
        spent: { $slice: [{ $concatArrays: ['$spent', ['$refreshHash']] }, -50] },
      },
    },
  ];
  const options = { updatePipeline: true };
  const session =
    (await Session.findOneAndUpdate({ refreshHash: old, ...live }, swap, options)) ??
    (await Session.findOneAndUpdate({ parentHash: old, used: false, ...live }, swap, options));
  if (session) return keys;
  const copied = await Session.findOneAndDelete({ spent: old });
  if (copied) {
    deps.live.drop(sessionRoom(copied._id));
    await audit({
      actor: 'system:sign-in',
      action: 'Signed a phone out: an old sign-in key was used again',
      target: `account ${copied.accountId}`,
      outcome: 'denied',
    });
  }
  throw unauthenticated();
}

/** Ends sessions and their live connections. Notifications to those phones stop with them. */
export async function endSessions(deps: Deps, filter: QueryFilter<SessionDoc>): Promise<number> {
  const sessions = await Session.find(filter);
  if (!sessions.length) return 0;
  await Session.deleteMany({ _id: { $in: sessions.map((s) => s._id) } });
  for (const s of sessions) deps.live.drop(sessionRoom(s._id));
  return sessions.length;
}

export async function describeMe(
  account: AccountDoc,
  { activeRole, pushToken }: Pick<SessionDoc, 'activeRole' | 'pushToken'>,
): Promise<Me> {
  const [grants, staff] = await Promise.all([
    RoleGrant.find({ accountId: account._id }),
    Staff.find({ accountId: account._id, active: true }),
  ]);
  const businesses = await Business.find({ _id: { $in: grants.flatMap((g) => g.businessId ?? []) } });
  grants.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
  const roles = grants.flatMap((g): Me['roles'] => {
    const base = { role: g.role, status: g.status, note: g.note ?? null };
    if (g.role !== 'business') return [{ ...base, business: null }];
    const business = businesses.find((b) => b._id.equals(g.businessId));
    const membership = staff.find((s) => s.businessId.equals(g.businessId));
    if (g.status === 'approved' && !membership) return [];
    const staffRole = membership?.staffRole ?? 'owner';
    return [
      {
        ...base,
        business: business
          ? {
              id: String(business._id),
              name: business.name,
              status: business.status,
              staffRole,
              permissions: g.status === 'approved' ? [...STAFF_ACCESS[staffRole]] : [],
            }
          : null,
      },
    ];
  });
  return {
    id: String(account._id),
    phone: account.phone,
    name: account.name,
    email: account.email ?? null,
    activeRole,
    language: account.language,
    push: Boolean(pushToken),
    roles,
  };
}

/** Signs out everywhere, frees the number and removes the profile now; the rest goes at `purgeAfter`. */
export async function deleteAccount(accountId: Types.ObjectId): Promise<Date> {
  const now = new Date();
  const purgeAfter = new Date(now.getTime() + PURGE_DAYS * DAY);
  await mongoose.connection.transaction(async (session) => {
    const owned = await Staff.find({ accountId, staffRole: 'owner', active: true }).session(session);
    const businessIds = owned.map((s) => s.businessId);
    const rider = await Rider.findOne({ accountId }).session(session);
    const open = await Order.exists({
      status: { $nin: CLOSED_ORDER_STATUSES },
      $or: [
        { customerId: accountId },
        { businessId: { $in: businessIds } },
        ...(rider ? [{ riderId: rider._id }] : []),
      ],
    }).session(session);
    if (open) throw new ApiError(409, 'ORDERS_OPEN', 'Orders in progress must finish or be cancelled first.');
    if (rider?.cashInHand)
      throw new ApiError(409, 'CASH_HELD', 'Hand in the delivery cash you’re holding first.');
    if (
      await Payout.exists({
        payeeId: { $in: [...businessIds, ...(rider ? [rider._id] : [])] },
        status: { $in: ['sending', 'unknown'] },
      }).session(session)
    )
      throw new ApiError(409, 'PAYOUT_OPEN', 'Wait for the payout that’s on its way first.');

    const deleted = await Account.updateOne(
      { _id: accountId, deletion: { $exists: false } },
      {
        $set: { phone: `deleted:${accountId}`, name: '', deletion: { requestedAt: now, purgeAfter } },
        $unset: { email: 1, referralCode: 1 },
      },
      { session },
    );
    if (deleted.modifiedCount !== 1) throw new ApiError(409, 'ALREADY_DELETED', 'This account is deleted.');
    await Session.deleteMany({ accountId }, { session });
    await RoleGrant.deleteMany({ accountId }, { session });
    await Address.deleteMany({ accountId }, { session });
    await Favourite.deleteMany({ accountId }, { session });
    await Staff.updateMany({ accountId }, { $set: { active: false } }, { session });
    await Business.updateMany(
      { _id: { $in: businessIds } },
      { $set: { open: false, status: 'suspended' } },
      { session },
    );
    if (rider) await Rider.updateOne({ _id: rider._id }, { $set: { status: 'offline' } }, { session });
  });
  return purgeAfter;
}
