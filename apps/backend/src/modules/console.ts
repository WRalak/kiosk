import {
  APPROVALS,
  here,
  TICKETS_OF,
  type AdminPower,
  type AdminRole,
  type AdminSection,
  type ApprovalKind,
} from '@kiosk/shared-types';
import { formatMoney } from '@kiosk/utilities';
import type { Request } from 'express';
import type { z } from 'zod';
import type { Deps } from '../app';
import { like } from '../database/model';
import { transaction, type Tx } from '../db';
import { ApiError, forbidden, notFound } from '../http/errors';
import { adminOf, whoDid } from '../middleware/auth';
import { AdminUser, Approval, type ApprovalDoc } from '../models/admin';
import { audit, type About } from '../services/audit';
import { configAt } from '../services/config';

export { like };
export const PAGE = 25;
export const paging = (page: number) => ({ skip: (page - 1) * PAGE, limit: PAGE });
/** 0712… as people type it, matched against 254712… as it is stored. A name has no digits, and matches no number. */
export const phoneLike = (q: string) =>
  like(q.replace(/\D/g, '').replace(/^0/, here().phone.prefix) || 'no number');

/** Set while something a second person agreed to is being carried out, so its audit entries say so. */
const agreed = new WeakMap<Request, string>();
/** The request being carried out, when there is one. */
export const agreedId = (req: Request) => agreed.get(req);
const entry = (req: Request, action: string, target: string, about: About = {}) => {
  return {
    ...whoDid(req),
    action,
    target,
    approvalId: agreed.get(req),
    ...about,
  };
};

export const can = (req: Request, section: AdminSection) => adminOf(req).access.sections.includes(section);
export const may = (req: Request, power: AdminPower) => adminOf(req).access.powers.includes(power);

/** The tickets a role works with. Rider operations sees riders' and nobody else's. */
export const ticketsOf = (req: Request) => {
  const only = TICKETS_OF[adminOf(req).user.role as AdminRole];
  return only ? { role: only } : {};
};

/** Some actions need more than being able to open the page. Refusals are recorded. */
export async function needPower(req: Request, power: AdminPower): Promise<void> {
  if (may(req, power)) return;
  await audit({ ...entry(req, `Tried to use ${power}`, req.path), outcome: 'denied' });
  throw forbidden('Your role can open this page but can’t do that.');
}

export const record = (req: Request, action: string, target: string, session?: Tx, about?: About) =>
  audit({ ...entry(req, action, target, about), outcome: 'ok' }, session);

/** Makes a change and its audit entry together, or neither. */
export const act = <T>(
  req: Request,
  action: string,
  target: string,
  work: (session: Tx) => Promise<T>,
  about?: About,
): Promise<T> =>
  transaction(async (session) => {
    const result = await work(session);
    await record(req, action, target, session, about);
    return result;
  });

// ---- Things that need a second person ----

interface Ask {
  title: string;
  detail?: string;
  amount?: number;
  subject: NonNullable<About['subject']>;
  reason: string;
}
type Done = { ok: true; waiting?: string };
type Carry = (req: Request, input: unknown) => Promise<unknown>;
/** Kept for each running app, because the work uses its services. */
const work = new WeakMap<Deps, Map<ApprovalKind, Carry>>();

/**
 * Something that may need two people. `run` is the work itself, and is the same whether one person was enough or a
 * second had to agree: then it runs as the second person, with exactly what the first one asked for.
 */
export function twoPeople<S extends z.ZodType>(
  deps: Deps,
  kind: ApprovalKind,
  schema: S,
  run: (req: Request, input: z.output<S>) => Promise<unknown>,
) {
  const mine = work.get(deps) ?? new Map<ApprovalKind, Carry>();
  work.set(
    deps,
    mine.set(kind, (req, input) => run(req, schema.parse(input))),
  );
  return async (req: Request, needed: boolean, input: z.input<S>, ask: Ask): Promise<Done> => {
    if (!needed) {
      await run(req, schema.parse(input));
      return { ok: true };
    }
    const { user } = adminOf(req);
    const [subjectKind, subjectId] = ask.subject;
    if (await Approval.exists({ kind, subjectId, status: 'waiting', expiresAt: { $gt: new Date() } }))
      throw new ApiError(409, 'ALREADY_ASKED', 'This is already waiting for a second person.');
    const { expireHours } = await configAt('approvals');
    const made = await act(
      req,
      `Asked for approval: ${ask.title}`,
      ask.detail ?? APPROVALS[kind].label,
      (session) =>
        Approval.create(
          {
            kind,
            title: ask.title,
            detail: ask.detail ?? '',
            amount: ask.amount,
            input,
            subjectKind,
            subjectId,
            reason: ask.reason,
            askedBy: user.id,
            expiresAt: new Date(Date.now() + expireHours * 3_600_000),
          },
          { session },
        ),
      { subject: ask.subject, reason: ask.reason },
    );
    return { ok: true, waiting: made.id };
  };
}

/** Money that leaves KIOSK, or is given away. */
const LIMITED: readonly ApprovalKind[] = ['refund', 'return_payment', 'credit'];
/** The largest refund this person may agree to, whether first or second. A super admin has no limit. */
export async function refundLimit(req: Request): Promise<number> {
  const { role } = adminOf(req).user;
  if (role === 'super_admin') return Infinity;
  const { refundLimits } = await configAt('approvals');
  return role === 'finance' || role === 'operations' ? refundLimits[role] : refundLimits.others;
}
const overLimit = (limit: number) =>
  `You can agree to refunds of up to ${formatMoney(limit)}. Ask someone with a higher limit.`;
/** Refuses an amount above what this person may agree to, and writes down that it was tried. */
export async function withinRefundLimit(req: Request, amount: number): Promise<void> {
  const limit = await refundLimit(req);
  if (amount <= limit) return;
  await audit({
    ...entry(req, `Tried to agree to ${formatMoney(amount)}, above their limit`, req.path),
    outcome: 'denied',
  });
  throw forbidden(overLimit(limit));
}

/** Why this person can't be the second one, or null when they can. `limit` is their refund limit. */
export function whyNot(req: Request, a: ApprovalDoc, limit: number): string | null {
  const { user } = adminOf(req);
  if (a.askedBy === user.id) return 'You asked for this, so someone else has to approve it.';
  if (user.madeBy === a.askedBy)
    return 'The person who asked also set up your sign-in, so someone else has to approve it.';
  if (!may(req, 'approve') || !may(req, APPROVALS[a.kind].power))
    return 'Your role can’t approve this kind of request.';
  if (LIMITED.includes(a.kind) && (a.amount ?? 0) > limit) return overLimit(limit);
  return null;
}

export async function decideApproval(
  deps: Deps,
  req: Request,
  id: string,
  { approve, note }: { approve: boolean; note: string },
): Promise<void> {
  const { user } = adminOf(req);
  const asked = await Approval.findById(id);
  if (!asked) throw notFound('Request not found.');
  const reason = whyNot(req, asked, await refundLimit(req));
  if (reason) {
    await audit({
      ...entry(req, `Tried to decide a request: ${asked.title}`, id, { approvalId: id }),
      outcome: 'denied',
    });
    throw forbidden(reason);
  }
  const by = await AdminUser.findById(asked.askedBy);
  if (approve && by?.madeBy === user.id)
    throw forbidden('You set up the sign-in of the person who asked, so someone else has to approve it.');
  if (approve && !by?.active)
    throw new ApiError(409, 'ASKER_GONE', 'The person who asked no longer works here. Refuse it instead.');
  const about: About = {
    approvalId: id,
    reason: note,
    ...(asked.subjectKind && { subject: [asked.subjectKind, asked.subjectId ?? ''] }),
  };
  // Taken first, so two people pressing at once can't run it twice.
  await act(
    req,
    `${approve ? 'Approved' : 'Refused'} a request from ${by?.email ?? 'someone'}: ${asked.title}`,
    asked.amount ? formatMoney(asked.amount) : asked.detail || APPROVALS[asked.kind].label,
    async (session) => {
      const taken = await Approval.updateOne(
        { id, status: 'waiting', expiresAt: { $gt: new Date() } },
        {
          $set: {
            status: approve ? 'approved' : 'refused',
            decidedBy: user.id,
            decidedAt: new Date(),
            note,
          },
        },
        { session },
      );
      if (!taken.matchedCount)
        throw new ApiError(409, 'NOT_WAITING', 'This has already been decided, or it ran out.');
    },
    about,
  );
  if (!approve) return;
  const carry = work.get(deps)?.get(asked.kind);
  try {
    if (!carry) throw new Error(`Nothing carries out ${asked.kind}`);
    agreed.set(req, id);
    await carry(req, asked.input);
    await Approval.updateOne({ id }, { $set: { doneAt: new Date() } });
  } catch (err) {
    // Refused by a rule that changed since it was asked for. Nothing was done.
    if (err instanceof ApiError)
      await Approval.updateOne({ id }, { $set: { status: 'failed', note: `${note} — ${err.message}` } });
    throw err;
  } finally {
    agreed.delete(req);
  }
}
