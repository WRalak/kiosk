import {
  categoriesOf,
  CLOSED_ORDER_STATUSES,
  DISPUTE_CATEGORIES,
  NO_ORDER_NEEDED,
  type AppealAbout,
  type AtFault,
  type DisputeCategory,
  type DisputeDecision,
  type Role,
} from '@kiosk/shared-types';
import type { z } from 'zod';
import type { problemResponse, problemsResponse, standingResponse } from '@kiosk/validation';
import type { Deps } from '../app';
import { isDuplicate, transaction, type Tx } from '../db';
import { ApiError, forbidden, notFound } from '../http/errors';
import { AdminUser, AuditLog } from '../models/admin';
import { TicketEvent } from '../models/care';
import { Upload } from '../models/delivery';
import { RoleGrant, type AccountDoc } from '../models/identity';
import { Business, Order, Rider, Staff, type OrderDoc } from '../models/marketplace';
import { Refund, Ticket, TicketFile, type TicketDoc } from '../models/payments';
import { Application, ApplicationEvent } from '../models/registration';
import { openRole, stopped } from './accounts';
import { configAt } from './config';
import { newReference } from './crypto';
import { remember } from './notify';
import { attachFile } from './storage';

/**
 * Disputes and appeals are tickets, so staff have one place for everything people write. These are the extra rules: who
 * may dispute which order, what the evidence is, how one ends, and who may look at a decision again.
 */
const DAY = 86_400_000;
const MOST_OPEN = 10;
const MOST_FILES = 15;
/** The path of the screen, in each app. */
export const problemPath = (role: Role, id: string) => `/${role}/problems/${id}`;

// ---- Who may dispute what ----

/** The orders that belong to somebody in the role they are using. The role is checked against its record every time. */
async function theirOrders(account: AccountDoc, role: Role) {
  if (role === 'customer') return { customerId: account.id };
  const { staff, riderId } = await openRole(account.id, role);
  if (role === 'rider') return { riderId: riderId! };
  if (!staff || !['owner', 'manager', 'order_manager', 'cashier'].includes(staff.staffRole))
    throw forbidden('Ask the owner or a manager to report this.');
  return {
    businessId: staff.businessId,
    // One whose payment never came was never the shop's.
    $or: [
      { paymentMethod: 'cash' as const },
      { paymentStatus: { $in: ['paid' as const, 'refunded' as const] } },
    ],
  };
}
const endedAt = (o: OrderDoc) =>
  (CLOSED_ORDER_STATUSES as readonly string[]).includes(o.status)
    ? (o.history.at(-1)?.at ?? o.updatedAt)
    : null;

export async function disputable(account: AccountDoc, role: Role, orderId?: string) {
  const { disputeDays } = await configAt('refunds');
  const mine = await theirOrders(account, role);
  const found = await Order.find({
    ...mine,
    ...(orderId ? { id: orderId } : { createdAt: { $gte: new Date(Date.now() - (disputeDays + 14) * DAY) } }),
  })
    .sort({ createdAt: -1 })
    .limit(30);
  const shops = await Business.find({ id: { $in: found.map((o) => o.businessId) } }).select('name');
  const since = Date.now() - disputeDays * DAY;
  return {
    categories: categoriesOf(role),
    days: disputeDays,
    orders: found
      .filter((o) => (endedAt(o)?.getTime() ?? Date.now()) >= since)
      .map((o) => ({
        id: o.id,
        number: o.number,
        with:
          role === 'business'
            ? (o.address?.estate ?? 'Collected')
            : (shops.find((b) => b.id === o.businessId)?.name ?? ''),
        total: o.total,
        at: o.createdAt.toISOString(),
      })),
  };
}

// ---- Opening one and adding to it ----

async function addFiles(deps: Deps, ticketId: string, accountId: string, keys: string[], session: Tx) {
  if (!keys.length) return;
  const already = await TicketFile.count({ ticketId }, { session });
  if (already + keys.length > MOST_FILES)
    throw new ApiError(409, 'TOO_MANY_FILES', `Up to ${MOST_FILES} files can be added.`);
  for (const fileKey of new Set(keys)) {
    await attachFile(deps.storage, fileKey, 'evidence', accountId, session);
    const { contentType } = await Upload.findOne({ key: fileKey }).session(session).orFail();
    await TicketFile.create({ ticketId, fileKey, contentType }, { session });
  }
}

export async function openDispute(
  deps: Deps,
  account: AccountDoc,
  role: Role,
  input: { category: DisputeCategory; orderId?: string | undefined; message: string; files: string[] },
): Promise<TicketDoc> {
  if (!categoriesOf(role).includes(input.category))
    throw new ApiError(400, 'WRONG_KIND', 'Choose what it is about from the list.');
  const { orders, days } = await disputable(account, role, input.orderId);
  if (!input.orderId && !NO_ORDER_NEEDED.includes(input.category))
    throw new ApiError(400, 'ORDER_NEEDED', 'Choose the order it is about.');
  if (input.orderId && !orders.length) {
    if (await Order.exists({ id: input.orderId, ...(await theirOrders(account, role)) }))
      throw new ApiError(409, 'TOO_LATE', `Orders can be disputed for ${days} days after they end.`);
    throw notFound('Order not found.');
  }
  if (input.category === 'not_received') {
    const order = await Order.findById(input.orderId!).orFail();
    if (order.status !== 'delivered')
      throw new ApiError(
        409,
        'NOT_DELIVERED',
        'This order isn’t marked as delivered. Follow it in Orders, or choose something else.',
      );
  }
  if ((await Ticket.count({ accountId: account.id, kind: 'dispute', status: 'open' })) >= MOST_OPEN)
    throw new ApiError(409, 'TOO_MANY', 'You have several reports open. Wait for an answer to those first.');
  try {
    return await transaction(async (session) => {
      const ticket = await Ticket.create(
        {
          accountId: account.id,
          role,
          kind: 'dispute',
          reference: newReference('KD'),
          category: input.category,
          message: input.message,
          ...(input.orderId && { orderId: input.orderId }),
          // Somebody says that goods or money are missing.
          ...(['not_received', 'false_claim', 'overcharged'].includes(input.category) && {
            priority: 'high' as const,
          }),
        },
        { session },
      );
      await addFiles(deps, ticket.id, account.id, input.files, session);
      return ticket;
    });
  } catch (err) {
    if (isDuplicate(err))
      throw new ApiError(409, 'ALREADY_OPEN', 'You’ve already reported this. Add to that report instead.');
    throw err;
  }
}

const own = async (account: AccountDoc, role: Role, id: string) => {
  const ticket = await Ticket.findOne({
    id,
    accountId: account.id,
    role,
    kind: { $in: ['dispute', 'appeal'] },
  });
  if (!ticket) throw notFound('Report not found.');
  return ticket;
};

export async function addTo(
  deps: Deps,
  account: AccountDoc,
  role: Role,
  id: string,
  { message, files }: { message: string; files: string[] },
): Promise<void> {
  const ticket = await own(account, role, id);
  await transaction(async (session) => {
    // Theirs to answer until now, so it goes back to staff.
    const open = await Ticket.updateOne(
      { id: ticket.id, status: 'open' },
      { $set: { ...(ticket.stage === 'pending' && { stage: 'open' as const }), updatedAt: new Date() } },
      { session },
    );
    if (!open.matchedCount)
      throw new ApiError(409, 'NOT_OPEN', 'This has been decided. You can ask for it to be looked at again.');
    await addFiles(deps, ticket.id, account.id, files, session);
    await TicketEvent.create(
      {
        ticketId: ticket.id,
        kind: message ? 'message' : 'evidence',
        text: message || `Added ${files.length === 1 ? 'a file' : `${files.length} files`}`,
        by: 'Them',
      },
      { session },
    );
  });
}

export async function withdraw(account: AccountDoc, role: Role, id: string): Promise<void> {
  const ticket = await own(account, role, id);
  if (ticket.sideOf) throw forbidden('KIOSK asked you about this. You can answer it, or leave it.');
  await transaction(async (session) => {
    const done = await Ticket.updateOne(
      { id: ticket.id, status: 'open' },
      { $set: { status: 'resolved', decision: 'withdrawn', resolvedAt: new Date(), resolvedBy: 'them' } },
      { session },
    );
    if (!done.matchedCount) throw new ApiError(409, 'NOT_OPEN', 'This has already been decided.');
    await TicketEvent.create(
      { ticketId: ticket.id, kind: 'resolved', text: 'Taken back by them', by: 'Them' },
      { session },
    );
    await closeSides(ticket.id, 'withdrawn', undefined, undefined, session);
  });
}

// ---- Looking at a decision again ----

/** Until when, or null when this can't be appealed: it is still open, was taken back, or already was. */
async function appealUntil(ticket: TicketDoc): Promise<Date | null> {
  if (ticket.kind !== 'dispute' || ticket.status !== 'resolved' || !ticket.resolvedAt) return null;
  if (!['partly', 'not_upheld', 'no_finding', 'not_recorded'].includes(ticket.decision ?? '')) return null;
  if (ticket.sideOf && ticket.decision !== 'not_upheld') return null;
  if (await Ticket.exists({ appealOf: ticket.id })) return null;
  const { appealDays } = await configAt('refunds');
  const until = new Date(ticket.resolvedAt.getTime() + appealDays * DAY);
  return until > new Date() ? until : null;
}

export async function appealDispute(
  account: AccountDoc,
  role: Role,
  id: string,
  message: string,
): Promise<TicketDoc> {
  const ticket = await own(account, role, id);
  if (!(await appealUntil(ticket)))
    throw new ApiError(
      409,
      'CANT_APPEAL',
      'This can’t be looked at again. Call support if something is new.',
    );
  return appeal(account, role, message, {
    appealAbout: 'dispute',
    appealOf: ticket.id,
    orderId: ticket.orderId,
    madeBy: ticket.decidedBy,
  });
}

async function appeal(
  account: AccountDoc,
  role: Role,
  message: string,
  about: {
    appealAbout: AppealAbout;
    appealOf?: string | undefined;
    orderId?: string | undefined;
    madeBy?: string | undefined;
  },
): Promise<TicketDoc> {
  try {
    return await Ticket.create({
      accountId: account.id,
      role,
      kind: 'appeal',
      reference: newReference('KA'),
      message,
      priority: 'high',
      ...about,
    });
  } catch (err) {
    if (isDuplicate(err)) throw new ApiError(409, 'ALREADY_ASKED', 'You’ve already asked about this.');
    throw err;
  }
}

const ownerOf = async (businessId: string) =>
  (await Staff.findOne({ businessId, staffRole: 'owner', active: true }))?.accountId;

/** What KIOSK has stopped or paused for this person in the app they are using. */
async function heldBack(account: AccountDoc, role: Role) {
  const limits = account.limits.filter((l) => stopped(account, l));
  const grant = role === 'customer' ? null : await RoleGrant.findOne({ accountId: account.id, role });
  const shop = grant?.businessId ? await Business.findById(grant.businessId) : null;
  const rider = grant?.riderId ? await Rider.findById(grant.riderId) : null;
  const subject = shop
    ? { kind: 'business' as const, id: shop.id, name: shop.name, paused: shop.status === 'suspended' }
    : rider
      ? { kind: 'rider' as const, id: rider.id, name: account.name, paused: rider.suspended }
      : null;
  // Only the owner speaks for a shop.
  const theirs = subject && (role === 'rider' || (await ownerOf(shop!.id)) === account.id);
  return {
    limits,
    suspension: theirs && subject.paused ? { ...subject, closed: grant?.status === 'rejected' } : null,
  };
}
const lastBy = async (subjectKind: 'customer' | 'business' | 'rider', subjectId: string, action: RegExp) =>
  AuditLog.findOne({ subjectKind, subjectId, action, outcome: 'ok' }).sort({ at: -1 });

/** Who paused a shop or a rider last, and what they said. Their own page and the registration both can. */
async function pausedBy(subject: { kind: 'business' | 'rider'; id: string }) {
  const registration = await Application.findOne({
    kind: 'registration',
    ...(subject.kind === 'business' ? { businessId: subject.id } : { riderId: subject.id }),
  });
  const [event, entry] = await Promise.all([
    registration &&
      ApplicationEvent.findOne({
        applicationId: registration.id,
        to: { $in: ['suspended', 'deactivated'] },
      }).sort({
        at: -1,
      }),
    lastBy(subject.kind, subject.id, /^Suspended a /),
  ]);
  const by = event?.by && (await AdminUser.findOne({ email: event.by }));
  return {
    madeBy: (by ? by.id : undefined) ?? entry?.actorId,
    reason: event?.note ?? registration?.note ?? entry?.reason ?? '',
  };
}

export async function appealStanding(
  account: AccountDoc,
  role: Role,
  about: 'limits' | 'suspension',
  message: string,
): Promise<TicketDoc> {
  const now = await heldBack(account, role);
  if (about === 'limits') {
    if (!now.limits.length) throw new ApiError(409, 'NOTHING_HELD', 'Your account isn’t limited.');
    const entry = await lastBy('customer', account.id, /^Restricted a customer/);
    return appeal(account, role, message, { appealAbout: about, madeBy: entry?.actorId });
  }
  if (!now.suspension) throw new ApiError(409, 'NOTHING_HELD', 'Nothing of yours is paused.');
  const { madeBy } = await pausedBy(now.suspension);
  return appeal(account, role, message, { appealAbout: about, madeBy });
}

// ---- What they see ----

type ProblemOut = z.input<typeof problemsResponse>['problems'][number];
const statusOf = (x: TicketDoc): ProblemOut['status'] =>
  x.status === 'resolved'
    ? 'decided'
    : x.stage === 'pending'
      ? 'waiting'
      : x.firstReplyAt || x.ownerId
        ? 'looking'
        : 'sent';

async function describe(tickets: TicketDoc[]): Promise<ProblemOut[]> {
  const orders = await Order.find({ id: { $in: tickets.flatMap((x) => x.orderId ?? []) } }).select('number');
  return tickets.map((x) => {
    const order = orders.find((o) => o.id === x.orderId);
    return {
      id: x.id,
      reference: x.reference ?? '',
      kind: x.kind === 'appeal' ? 'appeal' : x.sideOf ? 'asked' : 'dispute',
      category: x.category ?? null,
      about: x.appealAbout ?? null,
      order: order ? { id: order.id, number: order.number } : null,
      message: x.message,
      status: statusOf(x),
      decision: x.decision ?? null,
      at: x.createdAt.toISOString(),
      updatedAt: x.updatedAt.toISOString(),
    };
  });
}

export const problemsOf = async (account: AccountDoc, role: Role) =>
  describe(
    await Ticket.find({ accountId: account.id, role, kind: { $in: ['dispute', 'appeal'] } })
      .sort({ createdAt: -1 })
      .limit(50),
  );

export async function problemOf(
  deps: Deps,
  account: AccountDoc,
  role: Role,
  id: string,
): Promise<z.input<typeof problemResponse>> {
  const ticket = await own(account, role, id);
  const [[summary], events, files, refunds, until, appealed] = await Promise.all([
    describe([ticket]),
    TicketEvent.find({
      ticketId: ticket.id,
      kind: { $in: ['reply', 'message', 'evidence', 'reopened'] },
    }).sort({
      at: 1,
      id: 1,
    }),
    TicketFile.find({ ticketId: ticket.id }).sort({ at: 1 }),
    // Money that went back is between KIOSK and the customer.
    role === 'customer' && ticket.orderId
      ? Refund.find({ orderId: ticket.orderId }).sort({ createdAt: 1 })
      : [],
    appealUntil(ticket),
    Ticket.findOne({ appealOf: ticket.id }),
  ]);
  return {
    ...summary!,
    outcome: ticket.outcome ?? null,
    decidedAt: ticket.resolvedAt?.toISOString() ?? null,
    thread: events.map((e) => ({
      from: ['message', 'evidence'].includes(e.kind) ? ('you' as const) : ('kiosk' as const),
      text: e.kind === 'reopened' ? 'KIOSK is looking at this again.' : e.text,
      at: e.at.toISOString(),
    })),
    files: await Promise.all(
      files.map(async (f) => ({
        id: f.id,
        url: (await linkTo(deps, f.fileKey)) ?? null,
        pdf: f.contentType === 'application/pdf',
        at: f.at.toISOString(),
      })),
    ),
    refunds: refunds.map((r) => ({ amount: r.amount, status: r.status, at: r.createdAt.toISOString() })),
    canWrite: ticket.status === 'open',
    canWithdraw: ticket.status === 'open' && !ticket.sideOf,
    appealUntil: until?.toISOString() ?? null,
    appealId: appealed?.id ?? null,
  };
}
/** Null once the file went with its owner's account. */
export const linkTo = async (deps: Deps, key: string) =>
  (await Upload.exists({ key })) ? deps.storage.getUrl(key) : null;

export async function standingOf(account: AccountDoc, role: Role): Promise<z.input<typeof standingResponse>> {
  const now = await heldBack(account, role);
  const problems = await problemsOf(account, role);
  const asking = (about: AppealAbout) => problems.some((p) => p.about === about && p.status !== 'decided');
  return {
    limits: now.limits.length
      ? {
          what: now.limits,
          reason: account.limitsReason ?? '',
          until: account.limitsUntil?.toISOString() ?? null,
        }
      : null,
    suspension: now.suspension
      ? {
          name: now.suspension.name,
          closed: now.suspension.closed,
          reason: (await pausedBy(now.suspension)).reason,
        }
      : null,
    canAppeal: {
      limits: now.limits.length > 0 && !asking('limits'),
      suspension: Boolean(now.suspension) && !asking('suspension'),
    },
    problems,
  };
}

// ---- What staff do ----

/** Those KIOSK asked for their side hear how it ended for them, and can appeal if it was put down to them. */
async function closeSides(
  id: string,
  decision: DisputeDecision,
  atFault: AtFault | undefined,
  by: { id: string; email: string } | undefined,
  session: Tx,
) {
  const sides = await Ticket.find({ sideOf: id, status: 'open' }).session(session);
  for (const side of sides) {
    const theirs: DisputeDecision =
      decision === 'withdrawn' || decision === 'no_finding'
        ? 'no_finding'
        : atFault === side.role
          ? 'not_upheld'
          : 'upheld';
    const outcome =
      theirs === 'not_upheld'
        ? 'After looking at both sides and the records of the order, KIOSK found that this was on your side.'
        : theirs === 'upheld'
          ? 'After looking at both sides and the records of the order, KIOSK found nothing against you.'
          : 'This is closed. Nothing was found against you.';
    await Ticket.updateOne(
      { id: side.id },
      {
        $set: {
          status: 'resolved',
          decision: theirs,
          outcome,
          resolvedAt: new Date(),
          ...(atFault && { atFault }),
          ...(by && { resolvedBy: by.email, decidedBy: by.id }),
        },
      },
      { session },
    );
    await TicketEvent.create(
      { ticketId: side.id, kind: 'resolved', text: outcome, by: 'KIOSK' },
      { session },
    );
  }
  return sides;
}

/** Why this person can't be the one to look at it again, or null. */
export const whyNotAppeal = (ticket: Pick<TicketDoc, 'kind' | 'madeBy'>, userId: string): string | null =>
  ticket.kind === 'appeal' && ticket.madeBy === userId
    ? 'You made the decision they’re asking about, so someone else has to look at it.'
    : null;

/** What still stands in the way of telling somebody that KIOSK agrees with their appeal. */
export async function stillHeld(ticket: TicketDoc, account: AccountDoc | null): Promise<string | null> {
  if (ticket.kind !== 'appeal' || !account || ticket.appealAbout === 'dispute') return null;
  const now = await heldBack(account, ticket.role);
  if (ticket.appealAbout === 'limits' && now.limits.length)
    return 'Their account is still limited. Lift that first, on their page, and then agree with the appeal.';
  if (ticket.appealAbout === 'suspension' && now.suspension)
    return 'They are still paused. Open them again first, on their page, and then agree with the appeal.';
  return null;
}

export async function decide(
  ticket: TicketDoc,
  { decision, atFault, text }: { decision: DisputeDecision; atFault: AtFault; text: string },
  by: { id: string; email: string; name: string },
  session: Tx,
): Promise<TicketDoc[]> {
  const done = await Ticket.updateOne(
    { id: ticket.id, status: 'open' },
    {
      $set: {
        status: 'resolved',
        decision,
        atFault,
        outcome: text,
        decidedBy: by.id,
        resolvedBy: by.email,
        resolvedAt: new Date(),
        ...(!ticket.firstReplyAt && { firstReplyAt: new Date() }),
      },
    },
    { session },
  );
  if (!done.matchedCount) throw new ApiError(409, 'NOT_OPEN', 'Someone else has just decided this.');
  await TicketEvent.create({ ticketId: ticket.id, kind: 'resolved', text, by: by.name }, { session });
  return closeSides(ticket.id, decision, atFault, by, session);
}

/** Asks somebody else for their side, as a report of their own that they can answer with words and photos. */
export async function askSide(
  ticket: TicketDoc,
  order: OrderDoc,
  who: 'customer' | 'business' | 'rider',
  text: string,
  by: { name: string },
  session: Tx,
): Promise<TicketDoc> {
  if (who === ticket.role)
    throw new ApiError(400, 'SAME_SIDE', 'Reply to them instead: this is their report.');
  const accountId =
    who === 'customer'
      ? order.customerId
      : who === 'business'
        ? await ownerOf(order.businessId)
        : order.riderId && (await Rider.findById(order.riderId).session(session).orFail()).accountId;
  if (!accountId) throw new ApiError(409, 'NOBODY_TO_ASK', `There’s no ${who} to ask about this order.`);
  if (await Ticket.exists({ sideOf: ticket.id, role: who }, { session }))
    throw new ApiError(409, 'ALREADY_ASKED', 'They have already been asked. Write to them there.');
  const side = await Ticket.create(
    {
      accountId,
      role: who,
      kind: 'dispute',
      reference: newReference('KD'),
      ...(ticket.category && { category: ticket.category }),
      orderId: order.id,
      sideOf: ticket.id,
      message: text,
      stage: 'pending',
      firstReplyAt: new Date(),
    },
    { session },
  );
  await TicketEvent.create(
    { ticketId: ticket.id, kind: 'asked', text: `Asked the ${who} for their side: ${text}`, by: by.name },
    { session },
  );
  return side;
}

/** Tells somebody that something happened to their report. Kept in the app too. */
export const tellThem = (deps: Deps, ticket: TicketDoc, title: string, body: string) =>
  remember(deps, ticket.accountId, ticket.role, { title, body, path: problemPath(ticket.role, ticket.id) });

export const labelOf = (ticket: Pick<TicketDoc, 'category' | 'kind' | 'appealAbout'>): string =>
  ticket.kind === 'appeal'
    ? `Appeal about ${ticket.appealAbout === 'dispute' ? 'a decision' : ticket.appealAbout === 'limits' ? 'limits on their account' : 'being paused'}`
    : ticket.category
      ? DISPUTE_CATEGORIES[ticket.category].label
      : 'Dispute';
