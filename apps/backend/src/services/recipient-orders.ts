import { RECIPIENT_REPORTS, type RecipientNoticeKind, type RecipientReport } from '@kiosk/shared-types';
import { distanceKm, formatMoney, maskPhone } from '@kiosk/utilities';
import type { ChangeRecipient } from '@kiosk/validation';
import type { Deps } from '../app';
import { acrossCountries, enterCountry } from '../country';
import { transaction } from '../db';
import { ApiError, notFound } from '../http/errors';
import { Account, type AccountDoc } from '../models/identity';
import { Business, Order, type BusinessDoc, type OrderDoc } from '../models/marketplace';
import { OrderChange, RecipientNotice, type Details } from '../models/recipients';
import { audit } from './audit';
import { notify } from './notify';
import { deliveryPin, isClosed } from './orders';
import { consume } from './rate-limit';
import {
  checkRecipientRules,
  confirmItsThem,
  flagOf,
  linkHashOf,
  linkOf,
  linkTokenOf,
  markOfRecipient,
  noteRisk,
} from './recipients';
import { configAt } from './config';
import type { Caller } from './sign-in-guard';
import { centres } from './zones';

/** How long the private page still opens once an order is over. */
const LINK_DAYS = 7;

/** The buyer's name, if they agreed to it. Nothing else about them ever reaches the recipient. */
export async function senderOf(o: OrderDoc): Promise<string | null> {
  if (!o.recipient?.showSender) return null;
  const buyer = await Account.findById(o.customerId);
  return buyer && !buyer.deletion ? buyer.name || null : null;
}

function textFor(
  deps: Deps,
  o: OrderDoc,
  business: BusinessDoc,
  from: string | null,
  kind: RecipientNoticeKind,
): string {
  // This shows on a locked phone, so a chemist isn't named.
  const shop = business.category === 'pharmacy' ? 'a shop' : business.name;
  const what = o.recipient?.gift ? 'a gift' : `an order from ${shop}`;
  const link = linkOf(deps, o);
  const pin = deliveryPin(deps, o);
  switch (kind) {
    case 'sent_to_you':
      return [
        `${from ?? 'Someone'} sent you ${what} through KIOSK.`,
        o.paymentMethod === 'cash'
          ? `The rider collects ${formatMoney(o.total)} in cash.`
          : 'There is nothing to pay.',
        link ? `Follow it here: ${link}` : '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'on_the_way':
      return [
        `Your ${o.recipient?.gift ? 'gift' : 'order'} is on the way. Your PIN is ${pin}. Give it only once you have it in your hands.`,
        link ?? '',
      ]
        .filter(Boolean)
        .join(' ');
    case 'delivered':
      return `Your ${o.recipient?.gift ? 'gift' : 'order'} (${o.number}) was handed over. Didn’t get it? Call KIOSK support.`;
    case 'cancelled':
      return `The ${o.recipient?.gift ? 'gift' : 'order'} someone sent you (${o.number}) isn’t coming. There is nothing you need to do.`;
    case 'withdrawn':
      return `Order ${o.number} is no longer coming to you. Its link and PIN have stopped working.`;
  }
}

/** One SMS to whoever receives the order. They may have no KIOSK account, so there is nothing else to send. Never throws. */
export async function tellRecipient(deps: Deps, o: OrderDoc, kind: RecipientNoticeKind): Promise<void> {
  const { phone, version } = o.recipient ?? {};
  if (!phone || !version) return;
  const heard = (k: RecipientNoticeKind) => RecipientNotice.exists({ orderId: o.id, version, kind: k });
  if (await heard(kind)) return;
  // Somebody who never heard about it has nothing to be told about it ending.
  if ((kind === 'cancelled' || kind === 'withdrawn') && !(await heard('sent_to_you'))) return;
  let sent = false;
  // Store reviewers' orders are practice, and the numbers in them belong to nobody or to a stranger.
  if (!o.review)
    try {
      const business = await Business.findById(o.businessId).orFail();
      await deps.sms.send(phone, `KIOSK: ${textFor(deps, o, business, await senderOf(o), kind)}`);
      sent = !deps.sms.off;
    } catch (err) {
      await deps.report('sms', err, { message: 'SMS to a recipient failed' });
    }
  await RecipientNotice.create({ orderId: o.id, kind, version, sent });
}

export const saidBy = (o: Pick<OrderDoc, 'flags'>): RecipientReport[] =>
  RECIPIENT_REPORTS.filter((what) => o.flags.includes(flagOf(what)));

/** The order behind a private link, while the link still works. */
export async function orderByLink(deps: Deps, token: string): Promise<OrderDoc> {
  // Whoever opens it isn't signed in, so nothing else says which country the order is in.
  const o = await acrossCountries(() => Order.findOne({ recipientLinkHash: linkHashOf(deps, token) }).exec());
  if (o) enterCountry(o.country);
  const over = o && isClosed(o.status) && (o.history.at(-1)?.at ?? o.createdAt);
  if (!o?.recipient?.name || (over && Date.now() - over.getTime() > LINK_DAYS * 86_400_000))
    throw notFound('This link has ended. Ask whoever sent it to you for a new one.');
  return o;
}

const TOLD: Record<RecipientReport, (name: string, number: string) => string> = {
  not_expected: (name, number) =>
    `${name} says they aren’t expecting order ${number}. Check the number, and talk to them.`,
  wrong_address: (name, number) =>
    `${name} says the address on order ${number} is wrong. Open the order to correct it, or call KIOSK.`,
  cant_receive: (name, number) => `${name} says they can’t be there for order ${number}. Talk to them.`,
};
/** The recipient says something is wrong. The buyer and KIOSK's staff hear about it; nothing is cancelled by itself. */
export async function recipientSays(deps: Deps, token: string, what: RecipientReport): Promise<OrderDoc> {
  const o = await orderByLink(deps, token);
  if (isClosed(o.status)) throw new ApiError(409, 'ORDER_OVER', 'This order is already over.');
  await consume(`recipient-says:${o.id}`, 10, 86_400);
  const { matchedCount } = await Order.updateOne(
    { id: o.id, flags: { $ne: flagOf(what) } },
    { $addToSet: { flags: flagOf(what) } },
  );
  if (matchedCount) {
    await noteRisk(what, {
      accountId: o.customerId,
      orderId: o.id,
      phoneHash: o.recipient!.phoneHash,
      detail: `While the order was ${o.status.replaceAll('_', ' ')}`,
    });
    deps.background(
      notify(
        deps,
        [o.customerId],
        {
          title: 'Check your order',
          body: TOLD[what](o.recipient!.name!, o.number),
          path: `/customer/track/${o.id}`,
        },
        { to: 'customer', sms: true },
      ),
      'Recipient’s answer',
    );
  }
  return Order.findById(o.id).orFail();
}

// ---- Changing who or where ----

/** Until it is packed. After that a rider or the shop's staff may already be on the way with it. */
const CAN_CHANGE = ['pending', 'accepted', 'preparing'] as const;
export const canChangeRecipient = (o: OrderDoc) =>
  Boolean(o.recipient?.name) && (CAN_CHANGE as readonly string[]).includes(o.status);
/** The price and the rider's trip were worked out for the first place, so it can only move this far. */
const MOVE_KM = 0.5;
const MOST_CHANGES = 3;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => `${w[0] ?? ''}…`)
    .join(' ');
const LINES = ['landmark', 'street', 'building', 'house', 'directions'] as const;

export async function changeRecipient(
  deps: Deps,
  account: AccountDoc,
  orderId: string,
  input: ChangeRecipient,
  who: Omit<Caller, 'phone'>,
): Promise<OrderDoc> {
  const o = await Order.findOne({ id: orderId, customerId: account.id });
  if (!o) throw notFound('Order not found.');
  const old = o.recipient;
  if (!old?.name || !old.phone || !o.address)
    throw new ApiError(409, 'NOT_FOR_OTHERS', 'This order comes to you.');
  if (!canChangeRecipient(o))
    throw new ApiError(
      409,
      'TOO_LATE',
      isClosed(o.status)
        ? 'This order is over, so its details can’t change.'
        : 'The order is packed or on its way, so its details can’t change. Call KIOSK support.',
    );
  checkRecipientRules({ ...(await configAt('recipients')), on: true }, account, input);
  const NEW_AREA = new ApiError(
    409,
    'NEW_AREA',
    'That is a different place, with its own delivery price. Cancel this order and place a new one.',
  );
  if (input.estate !== o.address.estate) throw NEW_AREA;
  const centre = await centres();
  const from = o.address.location?.coordinates ?? centre(input.estate);
  const at = input.location && [input.location.lng, input.location.lat];
  if (at && distanceKm(from, at) > MOVE_KM) throw NEW_AREA;

  const altPhone = input.altPhone || undefined;
  const someoneNew = input.phone !== old.phone;
  const changed = [
    ...(input.name !== old.name ? ['name'] : []),
    ...(someoneNew ? ['phone'] : []),
    ...(altPhone !== (old.altPhone ?? undefined) ? ['other phone'] : []),
    ...LINES.filter((k) => (input[k] || '') !== (o.address![k] || '')),
    ...(at && distanceKm(from, at) > 0.001 ? ['place on the map'] : []),
  ];
  if (!changed.length) return o;
  if ((await OrderChange.count({ orderId: o.id, byKind: 'customer' })) >= MOST_CHANGES)
    throw new ApiError(
      409,
      'TOO_MANY_CHANGES',
      'This order has been changed several times already. Call KIOSK support.',
    );
  // Sending something already paid for, or already being packed, to another phone is what a thief would do.
  const code = o.status !== 'pending' || (someoneNew && o.paymentStatus === 'paid');
  if (code) await confirmItsThem(deps, account, input.code, who);

  const version = (old.version ?? 1) + (someoneNew ? 1 : 0);
  const next = { ...o, recipient: { ...old, version } };
  const details = (p: { name: string; phone: string; altPhone?: string | undefined }): Details => ({
    name: initials(p.name),
    phone: maskPhone(p.phone),
    ...(p.altPhone && { altPhone: maskPhone(p.altPhone) }),
  });
  const words = changed.join(', ');
  const before = details({ name: old.name, phone: old.phone, altPhone: old.altPhone });
  const after = details({ name: input.name, phone: input.phone, altPhone });
  const done = await transaction(async (session) => {
    const saved = await Order.findOneAndUpdate(
      { id: o.id, status: { $in: CAN_CHANGE }, 'recipient.version': old.version! },
      {
        $set: {
          recipient: {
            ...old,
            name: input.name,
            phone: input.phone,
            altPhone,
            phoneHash: markOfRecipient(deps, input.phone),
            version,
          },
          ...Object.fromEntries(
            LINES.map((k) => [`address.${k}`, input[k] || (k === 'building' ? '' : null)]),
          ),
          ...(at && { 'address.location': { type: 'Point' as const, coordinates: at } }),
          // The last recipient's link and PIN stop here.
          ...(someoneNew && {
            recipientLinkHash: linkHashOf(deps, linkTokenOf(deps, o.id, version)),
            deliveryPinHash: deps.vault.hash('delivery-pin', `${o.id}:${deliveryPin(deps, next)}`),
          }),
        },
      },
      { session },
    );
    if (!saved)
      throw new ApiError(409, 'ORDER_MOVED_ON', 'This order has changed. Refresh to see where it is now.');
    await OrderChange.create(
      {
        orderId: o.id,
        by: account.id,
        byKind: 'customer',
        verified: code ? 'code' : 'session',
        changed: words,
        before,
        after,
      },
      { session },
    );
    await audit(
      {
        actor: `customer:${account.id}`,
        action: 'Changed who receives an order',
        target: `${o.number}: ${words}`,
        subject: ['order', o.id],
        before,
        after,
        ip: who.ip,
        outcome: 'ok',
      },
      session,
    );
    if (o.status !== 'pending')
      await noteRisk(
        'late_change',
        {
          accountId: account.id,
          orderId: o.id,
          phoneHash: markOfRecipient(deps, input.phone),
          detail: `${words}. Confirmed with a code`,
        },
        session,
      );
    return saved;
  });
  deps.background(
    (async () => {
      if (someoneNew) {
        const heard = await RecipientNotice.exists({
          orderId: o.id,
          kind: 'sent_to_you',
          version: old.version!,
        });
        await tellRecipient(deps, o, 'withdrawn');
        if (heard) await tellRecipient(deps, done, 'sent_to_you');
      }
      // By SMS too, so the account's owner hears about it even if somebody else holds a signed-in phone.
      await notify(
        deps,
        [account.id],
        {
          title: 'Delivery details changed',
          body: `The delivery details of order ${o.number} were changed. If this wasn’t you, call KIOSK support now.`,
          path: `/customer/track/${o.id}`,
        },
        { to: 'customer', sms: true },
      );
    })(),
    'Changed recipient',
  );
  return done;
}
