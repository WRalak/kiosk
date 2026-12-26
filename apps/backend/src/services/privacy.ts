import type { Deps } from '../app';
import { MODELS } from '../database/model';
import { Consent, Contact } from '../models/care';
import { Address, Favourite, SavedProduct } from '../models/commerce';
import { CreditMove, PointMove, Referral } from '../models/finance';
import { Account, RoleGrant, Session } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { Payment, Refund, Ticket } from '../models/payments';
import { Recipient } from '../models/recipients';
import { Application, Notice } from '../models/registration';
import { deleteAccount } from './accounts';
import { accountRoom } from './rooms';
import { forget } from './sign-in-guard';

/** Closes the account, its live connections and what is remembered about signing in. */
export async function closeAccount(deps: Deps, account: { id: string; phone: string }): Promise<Date> {
  const purgeAfter = await deleteAccount(account.id);
  deps.live.drop(accountRoom(account.id));
  await forget(deps, account.phone);
  return purgeAfter;
}

/** How long KIOSK keeps what it doesn't keep for ever, from the same place that deletes it. */
export const keptFor = () =>
  MODELS.flatMap((m) =>
    // Some tables name the moment a row ends. The others name how long after a moment it does.
    m.options.expires?.[1] ? [{ what: m.name, days: Math.round(m.options.expires[1] / 86_400) }] : [],
  ).sort((a, b) => a.days - b.days);

/** Everything KIOSK holds about one person, for them to keep. Other people's details are left out. */
export async function dataOf(accountId: string) {
  const [
    account,
    roles,
    addresses,
    orders,
    tickets,
    credit,
    points,
    invited,
    favourites,
    savedProducts,
    consents,
    phones,
    contacts,
    people,
  ] = await Promise.all([
    Account.findById(accountId).orFail(),
    RoleGrant.find({ accountId }),
    Address.find({ accountId }),
    Order.find({ customerId: accountId }).sort({ createdAt: -1 }),
    Ticket.find({ accountId }).sort({ createdAt: -1 }),
    CreditMove.find({ accountId }).sort({ createdAt: -1 }),
    PointMove.find({ accountId }).sort({ createdAt: -1 }),
    Referral.find({ referrerId: accountId }),
    Favourite.find({ accountId }),
    SavedProduct.find({ accountId }),
    Consent.find({ accountId }).sort({ at: -1 }),
    Session.find({ accountId }),
    Contact.find({ accountId }).sort({ at: -1 }),
    Recipient.find({ accountId }),
  ]);
  const [payments, refunds, rider, shops, registrations, notices] = await Promise.all([
    Payment.find({ orderId: { $in: orders.map((o) => o.id) } }),
    Refund.find({ orderId: { $in: orders.map((o) => o.id) } }),
    Rider.findOne({ accountId }),
    Business.find({ id: { $in: roles.flatMap((r) => r.businessId ?? []) } }),
    Application.find({ accountId }),
    Notice.find({ accountId }).sort({ createdAt: -1 }),
  ]);
  return {
    madeAt: new Date().toISOString(),
    account: {
      phone: account.phone,
      name: account.name,
      email: account.email,
      language: account.language,
      joined: account.createdAt,
      credit: account.credit,
      referralCode: account.referralCode,
      restrictions: account.limits,
    },
    roles: roles.map((r) => ({ role: r.role, status: r.status, since: r.createdAt })),
    addresses: addresses.map(({ id: _id, accountId: _account, ...a }) => a),
    peopleTheyOrderFor: people.map(({ id: _id, accountId: _account, ...p }) => p),
    orders: orders.map((o) => ({
      number: o.number,
      at: o.createdAt,
      status: o.status,
      items: o.items.map((i) => ({
        name: i.name,
        qty: i.qty,
        price: i.unitPrice,
        note: i.note,
        measurements: i.measurements,
      })),
      deliveryFee: o.deliveryFee,
      serviceFee: o.serviceFee,
      discount: o.discount,
      total: o.total,
      address: o.address,
      // What they typed themselves. Nothing the recipient did or said is in here.
      ...(o.recipient && {
        sentTo: {
          name: o.recipient.name,
          phone: o.recipient.phone,
          gift: o.recipient.gift,
          message: o.recipient.message,
        },
      }),
      instructions: o.instructions,
      rating: o.rating,
      payment: o.paymentMethod,
    })),
    payments: payments.map((p) => ({
      at: p.createdAt,
      amount: p.amount,
      phone: p.phone,
      receipt: p.mpesaReceipt,
      status: p.status,
    })),
    refunds: refunds.map((r) => ({ at: r.createdAt, amount: r.amount, reason: r.reason, status: r.status })),
    support: tickets.map((x) => ({ at: x.createdAt, message: x.message, reply: x.reply, status: x.status })),
    credit: credit.map((c) => ({ at: c.createdAt, change: c.change, kind: c.kind })),
    points: points.map((c) => ({ at: c.createdAt, change: c.change, kind: c.kind })),
    invitations: invited.map((r) => ({ at: r.createdAt, status: r.status })),
    favourites: favourites.length,
    savedProducts: savedProducts.length,
    consents: consents.map((c) => ({ kind: c.kind, given: c.given, source: c.source, at: c.at })),
    contacts: contacts.map((c) => ({ at: c.at, how: c.channel, outcome: c.outcome, note: c.note })),
    registrations: registrations.map((a) => ({
      reference: a.reference,
      role: a.role,
      kind: a.kind,
      status: a.status,
      sent: a.submittedAt,
      details: a.form,
      nationalId: a.idSealed ? 'Held, encrypted' : undefined,
      documents: a.documents.map((d) => ({ type: d.type, sent: d.at })),
    })),
    messages: notices.map((n) => ({ at: n.createdAt, title: n.title, body: n.body })),
    phones: phones.map((s) => ({ device: s.device, app: s.app, since: s.createdAt })),
    ...(rider && {
      rider: {
        vehicle: rider.vehicle,
        plate: rider.plate,
        estate: rider.estate,
        deliveries: rider.drops,
        rating: rider.rating,
        emergencyContact: rider.emergency,
        areas: rider.areas,
        paidOn: rider.payPhone,
      },
    }),
    ...(shops.length && {
      businesses: shops.map((b) => ({
        name: b.name,
        category: b.category,
        estate: b.estate,
        kraPin: b.kraPin,
      })),
    }),
  };
}
