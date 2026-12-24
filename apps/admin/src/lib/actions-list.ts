import {
  adminCategories,
  adminCountries,
  adminPromotions,
  adminSettings,
  adminStaff,
  adminZones,
  approvePayoutsResponse,
  decisionResponse,
  linkResponse,
  newLogin,
  okResponse,
  preparedResponse,
} from '@kiosk/validation';
import { z } from 'zod';

/**
 * Everything the console can change, and nothing else: a browser names one of these, never an address. The
 * API checks the person's role again for each.
 */
export const ACTIONS = {
  'application.decide': ['POST', '/applications/:id/decision', decisionResponse],
  'order.photo': ['POST', '/orders/:id/photo', linkResponse],
  'order.unassign': ['POST', '/orders/:id/unassign', okResponse],
  'order.cancel': ['POST', '/orders/:id/cancel', okResponse],
  'zone.set': ['POST', '/zones/:id', adminZones],
  'business.status': ['POST', '/businesses/:id/status', okResponse],
  'business.till': ['POST', '/businesses/:id/till', okResponse],
  'business.plan': ['POST', '/businesses/:id/plan', okResponse],
  'document.business': ['POST', '/documents/business/:id/link', linkResponse],
  'document.rider': ['POST', '/documents/rider/:id/link', linkResponse],
  'expiry.business': ['POST', '/documents/business/:id/expiry', okResponse],
  'expiry.rider': ['POST', '/documents/rider/:id/expiry', okResponse],
  'rider.suspend': ['POST', '/riders/:id/suspend', okResponse],
  'rider.cash': ['POST', '/riders/:id/cash', okResponse],
  'customer.credit': ['POST', '/customers/:id/credit', okResponse],
  'categories.set': ['PUT', '/categories', adminCategories],
  'product.act': ['POST', '/products/:id', okResponse],
  'promotion.add': ['POST', '/promotions', adminPromotions],
  'promotion.active': ['POST', '/promotions/:id/active', adminPromotions],
  'campaign.act': ['POST', '/campaigns/:id', adminPromotions],
  'referral.decide': ['POST', '/referrals/:id', adminPromotions],
  'ledger.reverse': ['POST', '/ledger/:id/reverse', okResponse],
  'expense.add': ['POST', '/expenses', okResponse],
  'transfer.add': ['POST', '/transfers', okResponse],
  'payouts.prepare': ['POST', '/payouts/prepare', preparedResponse],
  'payouts.approve': ['POST', '/payouts/approve', approvePayoutsResponse],
  'payouts.cancel': ['POST', '/payouts/:id/cancel', okResponse],
  'payouts.resolve': ['POST', '/payouts/:id/resolve', okResponse],
  'payouts.hold': ['POST', '/payouts/hold', okResponse],
  'payment.check': ['POST', '/transactions/:id/check', z.looseObject({})],
  'payment.match': ['POST', '/transactions/:id/match', okResponse],
  'payment.return': ['POST', '/transactions/:id/return', okResponse],
  'refund.decide': ['POST', '/refunds/:id/decision', okResponse],
  'ticket.support': ['POST', '/support/:id', okResponse],
  'ticket.disputes': ['POST', '/disputes/:id', okResponse],
  'expiring.remind': ['POST', '/expiring/remind', okResponse],
  'settings.set': ['PUT', '/settings/:id', adminSettings],
  'commission.add': ['POST', '/commission', adminSettings],
  'staff.add': ['POST', '/staff', newLogin],
  'staff.set': ['PATCH', '/staff/:id', adminStaff],
  'staff.reset': ['POST', '/staff/:id/reset', newLogin],
  'country.check': ['POST', '/countries/check', adminCountries],
  'country.open': ['POST', '/countries/open', adminCountries],
  'staff.countries': ['PUT', '/staff/:id/countries', okResponse],
  'zone.add': ['POST', '/zones', adminZones],
  'me.password': ['POST', '/me/password', okResponse],
} as const satisfies Record<string, readonly [string, string, z.ZodType]>;
export type ActionName = keyof typeof ACTIONS;

/** Null for anything not on the list, or an id that could change the address. */
export function resolve(
  name: string,
  id?: string,
): { method: string; path: string; schema: z.ZodType } | null {
  if (!Object.hasOwn(ACTIONS, name)) return null;
  const [method, path, schema] = ACTIONS[name as ActionName];
  if (!path.includes(':id')) return { method, path, schema };
  return id && /^[\w]{1,40}$/.test(id) ? { method, path: path.replace(':id', id), schema } : null;
}
