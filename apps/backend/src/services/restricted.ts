import type { RestrictedEventKind } from '@kiosk/shared-types';
import { isInWindow, localTime, windowsText } from '@kiosk/utilities';
import type { ConfigOf } from '@kiosk/validation';
import { sql, type SQL } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Deps } from '../app';
import { pattern, rows, type Filter } from '../database/model';
import { transaction, type Tx } from '../db';
import { ApiError } from '../http/errors';
import * as t from '../models';
import { Zone } from '../models/commerce';
import { Business, Product, Staff, type OrderDoc } from '../models/marketplace';
import { Licence, RestrictedEvent, type LicenceDoc } from '../models/restricted';
import { audit } from './audit';
import { configAt } from './config';
import { notify } from './notify';

/**
 * Goods with a minimum age, such as alcohol. A thing is one of them when the shop or KIOSK's staff mark it, when its
 * name says so, or when the shop is for them, unless staff have cleared it. It can be seen and sold only while the
 * country's rules are switched on and in date, by a shop where those rules allow it, that holds every licence they ask
 * for. All of that is looked up each time, so a licence stops counting the minute it runs out.
 */
export const ALCOHOL =
  /\b(beer|lager|wines?|vodka|whisky|whiskey|gin|rum|brandy|cognac|tequila|liqueur|champagne|cider|stout|spirits|muratina|busaa|changaa|mnazi|tusker|guinness|chrome vodka|konyagi|kenya cane|cigarettes?|vapes?)\b/i;

/** Whether what a shop is for needs a licence. */
export const RESTRICTED_SHOP = sql`exists (select 1 from categories rc where rc.restricted and rc.key = any(
  case when cardinality(${t.businesses.subcategories}) = 0 then array[${t.businesses.category}] else ${t.businesses.subcategories} end))`;
export const RESTRICTED = sql`(${t.products['flags.ageRestricted']} or (not ${t.products['flags.ageCleared']} and (
  ${t.products.name} ~* ${pattern(ALCOHOL)} or ${t.products.businessId} in (select ${t.businesses.id} from ${t.businesses} where ${RESTRICTED_SHOP}))))`;

type Rules = ConfigOf<'restricted'>;
const today = () => localTime(new Date()).toISOString().slice(0, 10);
/** The words people agreed to and the age in them. New words mean agreeing again. */
const versionOf = ({ terms, minimumAge }: Rules) =>
  createHash('sha256').update(`${minimumAge}\n${terms}`).digest('hex').slice(0, 16);

/** Why nothing of the kind can be sold in this country today. Empty when it can. */
export function blockersOf(c: Rules): string[] {
  if (!c.on) return ['It is switched off for this country.'];
  return c.legal.reviewBy < today()
    ? [`The rules were to be checked again by ${c.legal.reviewBy}. Sales have stopped until someone does.`]
    : [];
}

const holds = (business: SQL, kinds: string[]) => sql`not exists (
  select 1 from unnest(${sql.param(kinds)}::text[]) needed(kind) where not exists (
    select 1 from licences l where l.business_id = ${business} and l.kind = needed.kind
      and l.status = 'approved' and l.expires_at > ${new Date()}))`;

export interface RestrictedNow {
  config: Rules;
  live: boolean;
  version: string;
  /** The shops that may sell them now. Empty while it is off. */
  sellers: string[];
}
export async function restrictedNow(): Promise<RestrictedNow> {
  const config = await configAt('restricted');
  const live = !blockersOf(config).length;
  const version = versionOf(config);
  if (!live) return { config, live, version, sellers: [] };
  const zones = await Zone.find({ active: true, region: { $in: config.places.map((p) => p.region) } });
  const estates = zones.filter((z) => placeOf(config, z)).map((z) => z.estate);
  const found = await rows<{ id: string }>(sql`select ${t.businesses.id} as id from ${t.businesses}
    where ${Business.where({ status: 'active', estate: { $in: estates } })} and ${holds(sql`${t.businesses.id}`, config.licences)}`);
  return { config, live, version, sellers: found.map((b) => b.id) };
}

/** The rules for one neighbourhood, if it may be sold there at all. */
const placeOf = (config: Rules, zone: { region: string; estate: string }) =>
  config.places.find((p) => p.region === zone.region && !p.except.includes(zone.estate));

/** Added to a search, so that customers never see what can't be sold to them. */
export const productsShown = ({ sellers }: RestrictedNow): Filter => ({
  $or: [{ businessId: { $in: sellers } }, { $sql: sql`not ${RESTRICTED}` }],
});
export const shopsShown = ({ sellers }: RestrictedNow): Filter => ({
  $or: [{ id: { $in: sellers } }, { $sql: sql`not ${RESTRICTED_SHOP}` }],
});
/** Which of these have a minimum age, whoever marked them. */
export const restrictedAmong = async (productIds: string[]): Promise<Set<string>> =>
  new Set(await Product.distinct('id', { id: { $in: productIds }, $sql: RESTRICTED }));

export async function noted(
  kind: RestrictedEventKind,
  about: {
    businessId?: string | undefined;
    orderId?: string | undefined;
    licenceId?: string | undefined;
    by: string;
    detail?: string;
  },
  session?: Tx,
): Promise<void> {
  await RestrictedEvent.create({ kind, ...about }, { session });
}

/** Refuses a basket with such goods in it unless every rule allows it. The time is checked when it is ordered. */
export async function checkRestricted(
  business: { id: string; name: string; estate: string },
  items: { id: string; name: string }[],
  estate: string,
) {
  const marked = await restrictedAmong(items.map((p) => p.id));
  const first = items.find((p) => marked.has(p.id));
  if (!first) return undefined;
  const rule = await restrictedNow();
  if (!rule.live)
    throw new ApiError(
      409,
      'RESTRICTED_OFF',
      `${first.name} can’t be sold on KIOSK here. Remove it to go on.`,
    );
  if (!rule.sellers.includes(business.id))
    throw new ApiError(
      409,
      'NOT_LICENSED',
      `${business.name} can’t sell ${first.name} on KIOSK. Remove it to go on.`,
    );
  const zone = await Zone.findOne({ estate });
  const place = zone && placeOf(rule.config, zone);
  if (!place) throw new ApiError(409, 'NOT_ALLOWED_THERE', `${first.name} can’t be delivered to ${estate}.`);
  return { ...rule, hours: place.hours, names: items.filter((p) => marked.has(p.id)).map((p) => p.name) };
}
export type RestrictedBasket = NonNullable<Awaited<ReturnType<typeof checkRestricted>>>;

/** How long after ordering something still has to be inside the hours it may be handed over. */
const ON_THE_WAY = 60 * 60_000;
export function checkRestrictedOrder(
  { config, hours, version }: RestrictedBasket,
  order: {
    confirmAdult: boolean;
    acceptTerms?: string | undefined;
    delivery: boolean;
    at: Date;
    now: boolean;
  },
): void {
  if (!order.confirmAdult)
    throw new ApiError(409, 'ADULT_ONLY', `Confirm you’re ${config.minimumAge} or older to order this.`);
  if (order.acceptTerms !== version)
    throw new ApiError(409, 'TERMS_CHANGED', 'Read and accept the terms for age-restricted goods first.');
  const until = new Date(order.at.getTime() + (order.delivery && order.now ? ON_THE_WAY : 0));
  if (!isInWindow(hours, order.at) || !isInWindow(hours, until))
    throw new ApiError(
      409,
      'NOT_NOW',
      `Age-restricted goods can be ${order.delivery ? 'delivered' : 'collected'} ${windowsText(hours)}. Choose a time inside those hours.`,
    );
}

/** At the door or the counter: ID was looked at, and it is still a time when it may be handed over. */
export async function checkHandover(
  order: Pick<OrderDoc, 'idAge' | 'address' | 'businessId'>,
  idChecked: boolean,
): Promise<void> {
  if (!order.idAge) return;
  if (!idChecked)
    throw new ApiError(
      409,
      'CHECK_ID',
      `Look at the customer’s ID first. They must be ${order.idAge} or older. If they aren’t, or have no ID, don’t hand it over.`,
    );
  const estate = order.address?.estate ?? (await Business.findById(order.businessId).orFail()).estate;
  const [config, zone] = await Promise.all([configAt('restricted'), Zone.findOne({ estate })]);
  const place = zone && placeOf(config, zone);
  if (!place || !isInWindow(place.hours, new Date()))
    throw new ApiError(
      409,
      'PAST_HOURS',
      'This can’t be handed over at this time. Take it back to the shop and report that it is past the hours.',
    );
}

// ---- Licences ----

export const endOfDay = (day: string, offset: string) => new Date(`${day}T23:59:59.999${offset}`);
/** Whether this shop holds everything the rules ask for. False while no licence has been named. */
export async function isLicensed(businessId: string, kinds: string[], session?: Tx): Promise<boolean> {
  if (!kinds.length) return false;
  const [row] = await rows<{ yes: boolean }>(sql`select ${holds(sql`${businessId}`, kinds)} as yes`, session);
  return row!.yes;
}
export const isRestrictedShop = (businessId: string, session?: Tx) =>
  Business.exists({ id: businessId, $sql: RESTRICTED_SHOP }, { session });

/** Pauses a shop that is for these goods once it has no licence, and brings it back when it has one again. */
export async function followLicence(
  businessId: string,
  by: string,
  session: Tx,
): Promise<'stopped' | 'restored' | null> {
  const { licences } = await configAt('restricted');
  if (await isLicensed(businessId, licences, session)) {
    const back = await Business.updateOne(
      { id: businessId, status: 'suspended', licenceStop: true },
      { $set: { status: 'active', licenceStop: false } },
      { session },
    );
    if (!back.matchedCount) return null;
    await noted('shop_restored', { businessId, by }, session);
    return 'restored';
  }
  if (!(await isRestrictedShop(businessId, session))) return null;
  const stopped = await Business.updateOne(
    { id: businessId, status: 'active' },
    { $set: { status: 'suspended', open: false, licenceStop: true } },
    { session },
  );
  if (!stopped.matchedCount) return null;
  await noted('shop_stopped', { businessId, by, detail: 'No licence in date' }, session);
  return 'stopped';
}

export async function tellOwner(deps: Deps, businessId: string, title: string, body: string): Promise<void> {
  const owners = await Staff.distinct('accountId', { businessId, staffRole: 'owner', active: true });
  await notify(deps, owners, { title, body }, { to: 'business', sms: true });
}

const BY = 'system:licences';
const DAY = 86_400_000;
/** Marks licences that have run out, pauses shops that can't sell without one, and warns before the day. */
export async function expireLicences(
  deps: Deps,
  claim: (name: string) => Promise<boolean>,
  now = new Date(),
): Promise<number> {
  const over = await Licence.find({ status: 'approved', expiresAt: { $lte: now } }).limit(200);
  for (const licence of over) {
    const stopped = await transaction(async (session) => {
      const { matchedCount } = await Licence.updateOne(
        { id: licence.id, status: 'approved' },
        { $set: { status: 'expired' } },
        { session },
      );
      if (!matchedCount) return null;
      const { businessId } = licence;
      const about = { businessId, licenceId: licence.id, by: BY };
      await noted('licence_expired', { ...about, detail: licence.kind }, session);
      await audit(
        {
          actor: BY,
          action: 'A licence ran out',
          target: `${licence.kind} ${licence.number}`,
          subject: ['business', businessId],
          outcome: 'ok',
        },
        session,
      );
      return { what: await followLicence(businessId, BY, session) };
    });
    if (stopped)
      await tellOwner(
        deps,
        licence.businessId,
        'Your licence has run out',
        stopped.what === 'stopped'
          ? `Your ${licence.kind} has run out, so your shop is paused. Send the new one in the app to open again.`
          : `Your ${licence.kind} has run out. Customers can’t see anything that needs it. Send the new one in the app.`,
      );
  }
  for (const [days, until] of [
    [30, 7],
    [7, 0],
  ] as const)
    for (const licence of await Licence.find({
      status: 'approved',
      expiresAt: { $gt: new Date(now.getTime() + until * DAY), $lte: new Date(now.getTime() + days * DAY) },
    }).limit(200))
      if (await claim(`licence:${licence.id}:${days}`))
        await tellOwner(
          deps,
          licence.businessId,
          'A licence is running out',
          `Your ${licence.kind} runs out on ${dayOf(licence)}. Send the new one in the app before then.`,
        );
  return over.length;
}

export const dayOf = (l: Pick<LicenceDoc, 'expiresAt'>) => localTime(l.expiresAt).toISOString().slice(0, 10);
export const toLicence = (l: LicenceDoc) => ({
  id: l.id,
  kind: l.kind,
  number: l.number,
  issuer: l.issuer,
  status: l.status,
  expiresOn: dayOf(l),
  note: l.note ?? null,
  sentAt: l.createdAt.toISOString(),
});
