import {
  adminCategories,
  countedResponse,
  trailResponse,
  adminCountries,
  adminPromotions,
  adminSettings,
  adminZones,
  applicationActResponse,
  approvePayoutsResponse,
  doneResponse,
  inviteMade,
  jobResponse,
  linkMade,
  linkResponse,
  madeResponse,
  previewResponse,
  reportFile,
  roleMade,
  revealResponse,
  newLogin,
  okResponse,
  preparedResponse,
  promotionStarted,
} from '@kiosk/validation';
import type { AdminLimit, AdminSection } from '@kiosk/shared-types';
import { z } from 'zod';

/**
 * Everything the console can change, and nothing else: a browser names one of these, never an address. The
 * API checks the person's role again for each.
 */
export const ACTIONS = {
  'application.act': ['POST', '/applications/:id/act', applicationActResponse],
  'document.application': ['POST', '/applications/:id/document', linkResponse],
  'dashboard.layout': ['PUT', '/dashboard', okResponse],
  'job.assign': ['POST', '/dispatch/:id/assign', okResponse],
  'refund.recommend': ['POST', '/orders/:id/recommend-refund', okResponse],
  'order.photo': ['POST', '/orders/:id/photo', linkResponse],
  'order.unassign': ['POST', '/orders/:id/unassign', okResponse],
  'order.address': ['POST', '/orders/:id/address', okResponse],
  'risk.review': ['POST', '/risks/:id', okResponse],
  'order.cancel': ['POST', '/orders/:id/cancel', okResponse],
  'zone.set': ['POST', '/zones/:id', adminZones],
  'business.status': ['POST', '/businesses/:id/status', okResponse],
  'business.timezone': ['POST', '/businesses/:id/timezone', okResponse],
  'business.till': ['POST', '/businesses/:id/till', okResponse],
  'business.plan': ['POST', '/businesses/:id/plan', okResponse],
  'document.business': ['POST', '/documents/business/:id/link', linkResponse],
  'document.rider': ['POST', '/documents/rider/:id/link', linkResponse],
  'expiry.business': ['POST', '/documents/business/:id/expiry', okResponse],
  'expiry.rider': ['POST', '/documents/rider/:id/expiry', okResponse],
  'rider.suspend': ['POST', '/riders/:id/suspend', okResponse],
  'rider.cash': ['POST', '/riders/:id/cash', okResponse],
  'customer.credit': ['POST', '/customers/:id/credit', doneResponse],
  'categories.set': ['PUT', '/categories', adminCategories],
  'category.add': ['POST', '/categories', adminCategories],
  'category.edit': ['PATCH', '/categories/:id', adminCategories],
  'licence.open': ['POST', '/licences/:id/link', linkResponse],
  'licence.decide': ['POST', '/licences/:id/decide', okResponse],
  'licence.withdraw': ['POST', '/licences/:id/withdraw', okResponse],
  'product.act': ['POST', '/products/:id', okResponse],
  'promotion.add': ['POST', '/promotions', promotionStarted],
  'promotion.active': ['POST', '/promotions/:id/active', adminPromotions],
  'campaign.act': ['POST', '/campaigns/:id', adminPromotions],
  'referral.decide': ['POST', '/referrals/:id', adminPromotions],
  'ledger.reverse': ['POST', '/ledger/:id/reverse', doneResponse],
  'expense.add': ['POST', '/expenses', okResponse],
  'transfer.add': ['POST', '/transfers', okResponse],
  'payouts.prepare': ['POST', '/payouts/prepare', preparedResponse],
  'payouts.approve': ['POST', '/payouts/approve', approvePayoutsResponse],
  'payouts.cancel': ['POST', '/payouts/:id/cancel', okResponse],
  'payouts.resolve': ['POST', '/payouts/:id/resolve', doneResponse],
  'payouts.hold': ['POST', '/payouts/hold', okResponse],
  'payment.check': ['POST', '/transactions/:id/check', z.looseObject({})],
  'payment.match': ['POST', '/transactions/:id/match', doneResponse],
  'payment.return': ['POST', '/transactions/:id/return', doneResponse],
  'refund.decide': ['POST', '/refunds/:id/decision', doneResponse],
  'ticket.support': ['POST', '/support/:id', okResponse],
  'dispute.ask': ['POST', '/disputes/:id/ask', madeResponse],
  'dispute.decide': ['POST', '/disputes/:id/decide', okResponse],
  'dispute.trail': ['POST', '/disputes/:id/trail', trailResponse],
  'document.dispute': ['POST', '/disputes/:id/files/:file', linkResponse],
  'assessment.review': ['POST', '/assessments/:id', okResponse],
  'risk.count': ['POST', '/assessments/check', countedResponse],
  'ticket.disputes': ['POST', '/disputes/:id', okResponse],
  'expiring.remind': ['POST', '/expiring/remind', okResponse],
  'settings.set': ['PUT', '/settings/:id', adminSettings],
  'commission.add': ['POST', '/commission', adminSettings],
  'staff.add': ['POST', '/staff', newLogin],
  'staff.edit': ['PATCH', '/staff/:id', okResponse],
  'staff.role': ['POST', '/staff/:id/role', doneResponse],
  'staff.status': ['POST', '/staff/:id/status', doneResponse],
  'staff.delete': ['POST', '/staff/:id/delete', doneResponse],
  'staff.reset': ['POST', '/staff/:id/reset', linkMade],
  'invite.add': ['POST', '/invitations', inviteMade],
  'invite.resend': ['POST', '/invitations/:id/resend', linkMade],
  'invite.revoke': ['POST', '/invitations/:id/revoke', okResponse],
  'session.end': ['POST', '/sessions/:id/end', okResponse],
  'role.add': ['POST', '/roles', roleMade],
  'role.rename': ['PATCH', '/roles/:id', okResponse],
  'role.retire': ['POST', '/roles/:id/retire', okResponse],
  'me.details': ['PATCH', '/me/details', okResponse],
  'country.check': ['POST', '/countries/check', adminCountries],
  'country.open': ['POST', '/countries/open', adminCountries],
  'staff.countries': ['PUT', '/staff/:id/countries', okResponse],
  'zone.add': ['POST', '/zones', adminZones],
  reveal: ['POST', '/reveal', revealResponse],
  'request.decide': ['POST', '/requests/:id', okResponse],
  'request.withdraw': ['POST', '/requests/:id/withdraw', okResponse],
  'permissions.set': ['PUT', '/permissions/:id', doneResponse],
  'privacy.open': ['POST', '/privacy', madeResponse],
  'privacy.act': ['POST', '/privacy/:id', doneResponse],
  'privacy.file': ['POST', '/privacy/:id/file', reportFile],
  'privacy.delivered': ['POST', '/privacy/:id/delivered', okResponse],
  'case.open': ['POST', '/cases', madeResponse],
  'case.act': ['POST', '/cases/:id', okResponse],
  'customer.limits': ['POST', '/customers/:id/limits', okResponse],
  'business.feature': ['POST', '/businesses/:id/feature', okResponse],
  'message.write': ['POST', '/messages', madeResponse],
  'message.test': ['POST', '/messages/:id/test', jobResponse],
  'message.send': ['POST', '/messages/:id/send', doneResponse],
  'message.cancel': ['POST', '/messages/:id/cancel', okResponse],
  'template.save': ['POST', '/templates', okResponse],
  'me.pins': ['PUT', '/me/pins', okResponse],
  'customer.signout': ['POST', '/customers/:id/sign-out', okResponse],
  'contact.add': ['POST', '/contacts', okResponse],
  'disclosure.ask': ['POST', '/disclosures', doneResponse],
  'settings.preview': ['POST', '/settings/:id/preview', previewResponse],
  'settings.restore': ['POST', '/settings/:id/restore', adminSettings],
  'draft.save': ['POST', '/drafts', adminSettings],
  'draft.discard': ['POST', '/drafts/:id/discard', adminSettings],
  'staff.signout': ['POST', '/staff/:id/sign-out', okResponse],
  'job.run': ['POST', '/health/run/:id', jobResponse],
  'me.password': ['POST', '/me/password', okResponse],
} as const satisfies Record<string, readonly [string, string, z.ZodType]>;
export type ActionName = keyof typeof ACTIONS;

/** The part of the console an address on the API belongs to, where its first word isn't the part's own name. */
const PART: Record<string, AdminSection[]> = {
  applications: ['approvals', 'riders'],
  campaigns: ['promotions'],
  referrals: ['promotions'],
  ledger: ['finance'],
  expenses: ['finance'],
  transfers: ['finance'],
  expiring: ['compliance'],
  licences: ['compliance'],
  commission: ['settings'],
  countries: ['settings'],
  drafts: ['settings'],
  cases: ['safety'],
  risks: ['safety'],
  assessments: ['safety'],
  messages: ['messaging'],
  templates: ['messaging'],
  disclosures: ['privacy'],
  contacts: ['businesses', 'riders', 'customers'],
  dispatch: ['orders'],
  // Whoever is signed in may ask for these. The API looks at the rest.
  dashboard: [],
  me: [],
  requests: [],
  reveal: [],
  // Each has a permission of its own, and the API says who has it.
  staff: [],
  invitations: [],
  sessions: [],
  roles: [],
  permissions: [],
};
/** Parts of which someone has to be able to change one before a button for this is any use to them. */
export function partsOf(name: ActionName): AdminSection[] {
  if (name === 'refund.recommend') return ['support', 'disputes'];
  if (name === 'business.plan') return ['settings'];
  if (name === 'order.photo' || name === 'settings.preview') return [];
  const [, first = '', kind] = ACTIONS[name][1].split('/');
  if (first === 'documents') return [kind === 'business' ? 'approvals' : 'riders'];
  return PART[first] ?? [first as AdminSection];
}

/** A role can be stopped from adding or removing while it still changes things. The API holds to this too. */
export const kindOf = (name: ActionName): AdminLimit | null =>
  /^me\.|^dashboard\./.test(name)
    ? null
    : /\.(delete|retire|discard|revoke)$|^licence\.withdraw$/.test(name)
      ? 'delete'
      : /\.(add|write|ask)$|^(case|privacy)\.open$|^refund\.recommend$/.test(name)
        ? 'create'
        : /\.(photo|preview|trail)$|^licence\.open$|^document\.|^reveal$|^request\./.test(name)
          ? null
          : 'edit';

const ID = /^\w{1,60}$/;
/** Null for anything not on the list, or an id that could change the address. */
export function resolve(
  name: string,
  id?: string,
): { method: string; path: string; schema: z.ZodType } | null {
  if (!Object.hasOwn(ACTIONS, name)) return null;
  const [method, path, schema] = ACTIONS[name as ActionName];
  if (!path.includes(':id')) return { method, path, schema };
  // A file in a dispute has two: "dispute:file".
  const [one = '', two = ''] = (id ?? '').split(':');
  if (!ID.test(one) || path.includes(':file') !== ID.test(two)) return null;
  return { method, path: path.replace(':id', one).replace(':file', two), schema };
}
