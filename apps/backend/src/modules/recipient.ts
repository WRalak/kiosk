import { recipientLinkBody, recipientReportBody, recipientView } from '@kiosk/validation';
import type { z } from 'zod';
import type { Deps } from '../app';
import type { Api } from '../http/route';
import { Account } from '../models/identity';
import { Business, Rider, type OrderDoc } from '../models/marketplace';
import { deliveryPin, isClosed } from '../services/orders';
import { orderByLink, recipientSays, saidBy, senderOf } from '../services/recipient-orders';
import { itemsNow, offOf, shortagesOf } from '../services/shortages';
import { trackingOf } from '../services/tracking';

/** What the holder of a link sees. Built field by field, so nothing about the buyer or the money can slip in. */
async function toView(deps: Deps, o: OrderDoc): Promise<z.input<typeof recipientView>> {
  const [missing, business, rider, from, tracking] = await Promise.all([
    shortagesOf(o.id),
    Business.findById(o.businessId).orFail(),
    o.riderId && !isClosed(o.status) ? Rider.findById(o.riderId) : null,
    senderOf(o),
    trackingOf(o),
  ]);
  const account = rider && (await Account.findById(rider.accountId));
  const { gift, message, name } = o.recipient!;
  const quiet = business.category === 'pharmacy';
  return {
    number: o.number,
    recipient: name ?? '',
    from,
    gift: gift ?? false,
    message: message ?? null,
    shop: quiet ? null : business.name,
    items: gift || quiet ? null : itemsNow(o, missing).map((i) => ({ name: i.name, qty: i.qty })),
    estate: o.address?.estate ?? '',
    status: o.status,
    history: o.history.map((h) => ({ status: h.status, at: h.at.toISOString() })),
    scheduledFor: o.scheduledFor?.toISOString() ?? null,
    // Until the rider has it, the time is to the shop and not to them.
    etaMinutes: ['on_the_way', 'arrived'].includes(tracking.stage) ? tracking.etaMinutes : null,
    progress: tracking.progress,
    live: tracking.live,
    rider: rider && account ? { name: account.name, phone: account.phone, plate: rider.plate ?? null } : null,
    pin: isClosed(o.status) ? null : deliveryPin(deps, o),
    cashToPay:
      o.paymentMethod === 'cash' && o.paymentStatus !== 'paid' && !isClosed(o.status)
        ? o.total - offOf(missing)
        : null,
    idAge: o.idAge ?? null,
    said: saidBy(o),
  };
}

/**
 * For people who receive an order and may have no account. The link they were sent is the only key: it can't be
 * guessed, opens one order, and stops soon after that order is over. It travels in the body, so no log holds it.
 */
export function recipientRoutes(api: Api, deps: Deps): void {
  const common = { tag: 'Recipient', security: 'public', method: 'post', response: recipientView } as const;
  api.route({
    ...common,
    path: '/v1/recipient/order',
    summary: 'The order behind a recipient’s private link',
    body: recipientLinkBody,
    handler: async ({ body }) => toView(deps, await orderByLink(deps, body.token)),
  });
  api.route({
    ...common,
    path: '/v1/recipient/report',
    summary: 'The recipient says it isn’t for them, the address is wrong, or they can’t be there',
    body: recipientReportBody,
    handler: async ({ body }) => toView(deps, await recipientSays(deps, body.token, body.what)),
  });
}
