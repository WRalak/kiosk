import { FAIL_REASONS, type AtFault } from '@kiosk/shared-types';
import { formatMoney, localTime } from '@kiosk/utilities';
import type { z } from 'zod';
import type { orderRecord, disputeEvidence, trailResponse } from '@kiosk/validation';
import { AdminUser } from '../models/admin';
import { Contact, TicketEvent } from '../models/care';
import { Job, LocationPing } from '../models/delivery';
import { Account } from '../models/identity';
import { Order, type OrderDoc } from '../models/marketplace';
import { Payment, Refund, Ticket, TicketFile, type TicketDoc } from '../models/payments';
import { RecipientNotice } from '../models/recipients';
import { OrderEvent, type OrderEventDoc } from '../models/trust';
import { configAt } from './config';
import { labelOf, stillHeld, whyNotAppeal } from './disputes';
import { dueAt } from './jobs';
import { FAR_METRES } from './order-record';
import { refundable } from './settle';
import { transaction } from '../db';

/**
 * Everything KIOSK has on record about an order that people disagree about, in one place. It is only read here. What
 * the records say is put in words, so that nobody has to know what a flag means, and a person decides.
 */
const PEOPLE = {
  customer: 'The customer',
  business: 'The shop',
  rider: 'The rider',
  system: 'KIOSK (automatic)',
};

type Timeline = z.input<typeof orderRecord>['events'];
export async function recordOf(orderId: string): Promise<Timeline> {
  const events = await OrderEvent.find({ orderId }).sort({ at: 1, seq: 1 });
  return named(events);
}
async function named(events: OrderEventDoc[]): Promise<Timeline> {
  const staff = await AdminUser.find({
    id: { $in: events.flatMap((e) => (e.byKind === 'staff' && e.by ? [e.by] : [])) },
  });
  return events.map((e) => ({
    kind: e.kind,
    value: e.value ?? null,
    byKind: e.byKind,
    by:
      e.byKind === 'staff'
        ? `${staff.find((s) => s.id === e.by)?.name ?? 'Someone'} at KIOSK`
        : PEOPLE[e.byKind],
    metres: e.metres ?? null,
    at: e.at.toISOString(),
  }));
}

const clock = (at: Date) => localTime(at).toISOString().slice(11, 16);
const paces = (metres: number) => (metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`);

interface Fact {
  text: string;
  supports: AtFault | null;
}
function factsOf(
  order: OrderDoc,
  events: OrderEventDoc[],
  payments: { status: string; amount: number; mpesaReceipt?: string | undefined; simulated: boolean }[],
): Fact[] {
  const facts: Fact[] = [];
  const of = (kind: OrderEventDoc['kind']) => events.filter((e) => e.kind === kind);
  const paid = payments.filter((p) => p.status === 'confirmed');
  for (const p of paid)
    facts.push({
      text: `${formatMoney(p.amount)} was confirmed by the payment provider${p.mpesaReceipt ? `, receipt ${p.mpesaReceipt}` : ''}${p.simulated ? '. It is a test payment, not real money' : ''}.`,
      supports: null,
    });
  if (!paid.length)
    facts.push({
      text:
        order.paymentMethod === 'cash'
          ? 'It was to be paid in cash, so only the hand-over shows that money changed hands.'
          : 'No payment for it was ever confirmed.',
      supports: null,
    });
  if (order.status === 'delivered') {
    const pin = of('pin_right').at(-1);
    if (pin)
      facts.push({
        text: `The customer’s own PIN was entered at ${clock(pin.at)}. Only the customer, or who they sent it to, can see it.`,
        supports: order.deliveryMode === 'kiosk_rider' ? 'rider' : 'business',
      });
    else if (of('photo').length || order.proofPhotoKey)
      facts.push({ text: 'It was finished with a photo, not the customer’s PIN.', supports: 'customer' });
    const place = of('handed_over').at(-1);
    if (place)
      facts.push(
        place.metres == null
          ? { text: 'The rider’s phone gave no position when it was finished.', supports: null }
          : {
              text: `The rider’s phone was ${paces(place.metres)} from the address when it was finished.`,
              supports: place.metres > FAR_METRES ? 'customer' : 'rider',
            },
      );
  }
  const wrong = of('pin_wrong').length;
  if (wrong)
    facts.push({ text: `A wrong PIN was tried ${wrong === 1 ? 'once' : `${wrong} times`}.`, supports: null });
  const failed = of('not_delivered').at(-1);
  if (failed)
    facts.push({
      text: `The rider said: ${FAIL_REASONS.find((r) => r.key === failed.value)?.label ?? failed.value}${failed.metres == null ? '. Their phone gave no position' : `, ${paces(failed.metres)} from the address`}.`,
      supports: failed.metres == null ? null : failed.metres > FAR_METRES ? 'customer' : 'rider',
    });
  const collected = of('collected').at(-1);
  if (collected?.metres != null && collected.metres > FAR_METRES)
    facts.push({
      text: `It was marked as collected ${paces(collected.metres)} from the shop.`,
      supports: null,
    });
  const waited = of('arrived')[0];
  if (waited && collected) {
    const minutes = Math.round((collected.at.getTime() - waited.at.getTime()) / 60_000);
    if (minutes > 15)
      facts.push({ text: `The rider waited ${minutes} minutes at the shop.`, supports: 'rider' });
  }
  if (order.deliveredAt && order.deliveredAt > dueAt(order) && order.deliveryMode === 'kiosk_rider')
    facts.push({
      text: `It arrived ${Math.round((order.deliveredAt.getTime() - dueAt(order).getTime()) / 60_000)} minutes later than promised.`,
      supports: 'customer',
    });
  return facts;
}

/** Every answer, message and note to a person about this order, oldest first. */
async function messagesAbout(order: OrderDoc) {
  const tickets = await Ticket.find({ orderId: order.id }).sort({ createdAt: 1 });
  const [events, notices, contacts] = await Promise.all([
    TicketEvent.find({
      ticketId: { $in: tickets.map((x) => x.id) },
      kind: { $in: ['reply', 'message', 'resolved', 'reopened'] },
    }),
    RecipientNotice.find({ orderId: order.id }),
    Contact.find({ accountId: order.customerId, at: { $gte: order.createdAt } }).limit(20),
  ]);
  return [
    ...tickets.map((x) => ({
      at: x.createdAt,
      from: x.sideOf ? 'KIOSK' : PEOPLE[x.role],
      to: x.sideOf ? PEOPLE[x.role] : 'KIOSK',
      how: x.reference ?? 'Support',
      text: x.message,
    })),
    ...events.map((e) => {
      const x = tickets.find((y) => y.id === e.ticketId)!;
      const theirs = e.kind === 'message';
      return {
        at: e.at,
        from: theirs ? PEOPLE[x.role] : e.by,
        to: theirs ? 'KIOSK' : PEOPLE[x.role],
        how: x.reference ?? 'Support',
        text: e.text,
      };
    }),
    ...notices.map((n) => ({
      at: n.at,
      from: 'KIOSK (automatic)',
      to: 'The person receiving it',
      how: n.sent ? 'SMS' : 'SMS that failed',
      text: n.kind.replaceAll('_', ' '),
    })),
    ...contacts.map((c) => ({
      at: c.at,
      from: c.by,
      to: 'The customer',
      how: c.channel,
      text: c.note,
    })),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((m) => ({ ...m, at: m.at.toISOString() }));
}

export async function evidenceOf(
  ticket: TicketDoc,
  who: { id: string; canLocate: boolean },
): Promise<z.input<typeof disputeEvidence>> {
  const family = ticket.sideOf ? [ticket.sideOf] : [ticket.id];
  const [order, sides, parent, about, appealed, person] = await Promise.all([
    ticket.orderId ? Order.findById(ticket.orderId) : null,
    Ticket.find({ sideOf: { $in: family } }).sort({ createdAt: 1 }),
    ticket.sideOf ? Ticket.findById(ticket.sideOf) : null,
    ticket.appealOf ? Ticket.findById(ticket.appealOf) : null,
    Ticket.findOne({ appealOf: ticket.id }),
    Account.findById(ticket.accountId),
  ]);
  const related = [ticket, ...sides, ...(parent ? [parent] : []), ...(about ? [about] : [])];
  const [files, people, answers, staff, earlier] = await Promise.all([
    TicketFile.find({ ticketId: { $in: related.map((x) => x.id) } }).sort({ at: 1 }),
    Account.find({ id: { $in: related.map((x) => x.accountId) } }).select('name'),
    TicketEvent.find({ ticketId: { $in: sides.map((s) => s.id) }, kind: { $in: ['message', 'evidence'] } }),
    AdminUser.find({ id: { $in: [ticket.decidedBy, ticket.madeBy].flatMap((x) => x ?? []) } }),
    Ticket.find({
      accountId: ticket.accountId,
      kind: 'dispute',
      sideOf: { $exists: false },
      id: { $ne: ticket.id },
    }).select('decision'),
  ]);
  const nameOf = (id: string | undefined) => staff.find((s) => s.id === id)?.name ?? null;
  const short = (x: TicketDoc) => ({ id: x.id, reference: x.reference ?? labelOf(x) });
  return {
    reference: ticket.reference ?? null,
    category: ticket.category ?? null,
    decision: ticket.decision ?? null,
    atFault: ticket.atFault ?? null,
    decidedBy: nameOf(ticket.decidedBy),
    appeal: ticket.appealAbout
      ? {
          about: ticket.appealAbout,
          of: about && short(about),
          madeBy: nameOf(ticket.madeBy),
          whyNot: whyNotAppeal(ticket, who.id),
          still: await stillHeld(ticket, person),
        }
      : null,
    appealedIn: appealed ? { ...short(appealed), status: appealed.status } : null,
    files: files.map((f) => ({
      id: f.id,
      pdf: f.contentType === 'application/pdf',
      at: f.at.toISOString(),
      from: PEOPLE[related.find((x) => x.id === f.ticketId)!.role],
    })),
    sides: sides
      .filter((s) => s.id !== ticket.id)
      .map((s) => ({
        ...short(s),
        role: s.role,
        name: people.find((p) => p.id === s.accountId)?.name || 'No name',
        answered: answers.some((a) => a.ticketId === s.id),
      })),
    sideOf: parent && short(parent),
    facts: [],
    earlier: {
      made: earlier.length,
      agreed: earlier.filter((x) => ['upheld', 'partly'].includes(x.decision ?? '')).length,
      notAgreed: earlier.filter((x) => x.decision === 'not_upheld').length,
    },
    order: null,
    ...(order && (await aboutOrder(order, who.canLocate))),
  };
}

async function aboutOrder(order: OrderDoc, canLocate: boolean) {
  const { serviceFeeRefundable } = await configAt('refunds');
  const [events, payments, refunds, job, messages, left] = await Promise.all([
    OrderEvent.find({ orderId: order.id }).sort({ at: 1, seq: 1 }),
    Payment.find({ orderId: order.id }).sort({ createdAt: 1 }),
    Refund.find({ orderId: order.id }).sort({ createdAt: 1 }),
    Job.findOne({ 'drops.orderId': order.id }).sort({ createdAt: -1 }),
    messagesAbout(order),
    transaction((session) => refundable(order, serviceFeeRefundable, session)),
  ]);
  const trail = job && (await LocationPing.exists({ jobId: job.id }));
  return {
    facts: factsOf(order, events, payments),
    order: {
      id: order.id,
      number: order.number,
      total: order.total,
      refundable: order.status === 'delivered' && order.paymentStatus === 'paid' ? Math.max(0, left) : 0,
      cash: order.paymentMethod === 'cash',
      events: await named(events),
      payments: payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        status: p.status,
        receipt: p.mpesaReceipt ?? null,
        verifiedAt: p.verifiedAt?.toISOString() ?? null,
        simulated: p.simulated,
        at: p.createdAt.toISOString(),
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        amount: r.amount,
        status: r.status,
        reason: r.reason,
        at: r.createdAt.toISOString(),
      })),
      photo: Boolean(order.proofPhotoKey),
      trail: !trail ? ('none' as const) : canLocate ? ('open' as const) : ('hidden' as const),
      messages,
    },
  };
}

/** Where the rider went with this order. A few hundred points at most, spread evenly. */
export async function trailOf(orderId: string): Promise<z.input<typeof trailResponse> | null> {
  const job = await Job.findOne({ 'drops.orderId': orderId }).sort({ createdAt: -1 });
  if (!job) return null;
  const pings = await LocationPing.find({ jobId: job.id }).sort({ at: 1 }).limit(5000);
  if (!pings.length) return null;
  const at = ([lng, lat]: number[]) => ({ lng: lng!, lat: lat! });
  const every = Math.ceil(pings.length / 400);
  const quiet = pings.map((p, i) => (i ? p.at.getTime() - pings[i - 1]!.at.getTime() : 0));
  return {
    shop: at(job.pickup.coordinates),
    door: at(job.drops.find((d) => d.orderId === orderId)!.location.coordinates),
    points: pings
      .filter((_, i) => i % every === 0 || i === pings.length - 1)
      .map((p) => ({ ...at(p.location.coordinates), at: p.at.toISOString() })),
    gap: Math.round(Math.max(...quiet) / 60_000),
  };
}
