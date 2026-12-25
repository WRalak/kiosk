import { sql } from 'drizzle-orm';
import { maskPhone } from '@kiosk/utilities';
import type { RecipientReport, RiskKind } from '@kiosk/shared-types';
import type { ConfigOf, CreateOrder } from '@kiosk/validation';
import type { Deps } from '../app';
import type { Tx } from '../db';
import { ApiError } from '../http/errors';
import type { AccountDoc } from '../models/identity';
import { Order, orders, type OrderDoc } from '../models/marketplace';
import { RiskEvent } from '../models/recipients';
import { checkOtp, requestOtp } from './otp';
import type { Caller } from './sign-in-guard';

/**
 * Orders for somebody other than the buyer. The buyer still places and pays for the order; these are the extra rules
 * about who it goes to. Changing it once placed, and telling the recipient, are in `recipient-orders.ts`.
 */
const DAY = 86_400_000;

export const markOfRecipient = (deps: Deps, phone: string) => deps.vault.hash('recipient-phone', phone);
/** What the recipient told us from their link. Kept with the order's other flags. */
export const flagOf = (what: RecipientReport) => `recipient_${what}`;

export async function noteRisk(
  kind: RiskKind,
  about: { accountId: string; orderId?: string; phoneHash?: string | undefined; detail?: string },
  session?: Tx,
): Promise<void> {
  await RiskEvent.create({ kind, ...about }, { session });
}

const needCode = (deps: Deps, account: AccountDoc) =>
  new ApiError(
    403,
    'CONFIRM_NEEDED',
    `To keep your account safe, confirm this with a code sent to ${maskPhone(account.phone)}.`,
  );
/** The buyer shows that they still hold the phone the account belongs to, not only a phone that is signed in. */
export async function confirmItsThem(
  deps: Deps,
  account: AccountDoc,
  code: string | undefined,
  who: Omit<Caller, 'phone'>,
): Promise<void> {
  if (!code) throw needCode(deps, account);
  await checkOtp(deps, { ...who, phone: account.phone }, code);
}
export const sendConfirmCode = (deps: Deps, account: AccountDoc, who: Omit<Caller, 'phone'>) =>
  requestOtp(deps, { ...who, phone: account.phone }, 'to confirm a delivery to someone else');

/** Refuses what KIOSK doesn't do for somebody else, before any price is worked out. */
export function checkRecipientRules(
  config: ConfigOf<'recipients'>,
  account: AccountDoc,
  recipient: { phone: string },
): void {
  if (!config.on)
    throw new ApiError(409, 'RECIPIENTS_OFF', 'Ordering for someone else isn’t available at the moment.');
  if (recipient.phone === account.phone)
    throw new ApiError(409, 'THATS_YOU', 'That is your own number. Choose Deliver to me.');
}
/** Whether whoever receives it may be asked for cash. */
export const cashForOthers = (config: ConfigOf<'recipients'>, gift: boolean) => config.cash && !gift;
/** For placing an order, and for changing one to cash afterwards. */
export function checkCashForOthers(config: ConfigOf<'recipients'>, gift: boolean): void {
  if (!cashForOthers(config, gift))
    throw new ApiError(
      409,
      'NO_CASH',
      gift
        ? 'A gift is paid for in the app, so nobody is asked for money at the door.'
        : 'Orders for someone else are paid in the app, so nobody is asked for money at the door.',
    );
}

/**
 * Looks at how this person has been ordering for others. Unusual never means wrong: the buyer proves who they are
 * with a code and carries on. Only the daily limit, and a recipient who said no, stop an order. Gives back what was
 * unusual, to be kept with the order.
 */
export async function checkRecipientRisk(
  deps: Deps,
  account: AccountDoc,
  recipient: { phone: string },
  order: Pick<CreateOrder, 'confirmCode'> & { value: number; config: ConfigOf<'recipients'> },
  who: Omit<Caller, 'phone'>,
): Promise<[RiskKind, string][]> {
  const { config, value } = order;
  const phoneHash = markOfRecipient(deps, recipient.phone);
  const mine = { customerId: account.id };
  const since = (days: number) => ({ $gte: new Date(Date.now() - days * DAY) });
  const [saidNo, today, known, failed] = await Promise.all([
    RiskEvent.exists({
      accountId: account.id,
      phoneHash,
      kind: 'not_expected',
      $or: [{ outcome: { $exists: false } }, { outcome: { $ne: 'innocent' } }],
    }),
    Order.totals<{ mark: string }>(
      { mark: sql`distinct ${orders['recipient.phoneHash']}` },
      { ...mine, 'recipient.phoneHash': { $exists: true }, createdAt: since(1) },
    ),
    Order.exists({ ...mine, 'recipient.phoneHash': phoneHash, status: 'delivered' }),
    Order.count({
      ...mine,
      'recipient.version': { $exists: true },
      failReason: { $exists: true },
      createdAt: since(30),
    }),
  ]);
  const about = { accountId: account.id, phoneHash };
  if (saidNo)
    throw new ApiError(
      409,
      'RECIPIENT_SAID_NO',
      'This person told us they weren’t expecting your order. Talk to them first, then call KIOSK support.',
    );
  const people = new Set([...today.map((x) => x.mark), phoneHash]).size;
  if (people > config.maxPeople) {
    if (!(await RiskEvent.exists({ accountId: account.id, kind: 'too_many', at: since(1) })))
      await noteRisk('too_many', { ...about, detail: `${people} people in 24 hours` });
    throw new ApiError(
      409,
      'TOO_MANY_PEOPLE',
      `You can order for up to ${config.maxPeople} people in 24 hours. Try again tomorrow, or call KIOSK support.`,
    );
  }
  const signs: [RiskKind, string][] = [
    ...(people > config.codeAfterPeople
      ? [['many_people', `${people} people in 24 hours`] as [RiskKind, string]]
      : []),
    ...(!known && value > config.codeOver
      ? [['large_first', `First order for this number: ${value}`] as [RiskKind, string]]
      : []),
    ...(failed >= config.codeAfterFails
      ? [['failed_before', `${failed} failed in 30 days`] as [RiskKind, string]]
      : []),
  ];
  if (signs.length) await confirmItsThem(deps, account, order.confirmCode, who);
  return signs.map(([kind, detail]) => [kind, `${detail}. Confirmed with a code`]);
}

/** The part of a link that nobody can guess. Made again from the order whenever it is needed, and never stored. */
export const linkTokenOf = (deps: Deps, orderId: string, version: number) =>
  deps.vault.hash('recipient-token', `${orderId}:${version}`).slice(0, 24);
export const linkHashOf = (deps: Deps, token: string) => deps.vault.hash('recipient-link', token);
/** On a developer's computer the website is where `npm run dev:admin` puts it. */
const siteOf = ({ env }: Deps) =>
  (env.SITE_URL ?? (env.KIOSK_ENV === 'development' ? 'http://localhost:3000' : ''))?.replace(/\/$/, '');
/** Null until KIOSK has a website address to put in front of it. */
export const linkOf = (deps: Deps, order: Pick<OrderDoc, 'id' | 'recipient'>): string | null =>
  siteOf(deps) && order.recipient?.version
    ? `${siteOf(deps)}/r#${linkTokenOf(deps, order.id, order.recipient.version)}`
    : null;
