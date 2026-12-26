import type { Role } from '@kiosk/shared-types';
import type { Deps } from '../app';
import { Account, Session, type AccountDoc } from '../models/identity';
import { Notice } from '../models/registration';

export interface Message {
  title: string;
  body: string;
  /** The screen to open. */
  path?: string;
}
export type PushSender = (token: string, message: Message) => Promise<'sent' | 'gone'>;

export const expoPush =
  (http: typeof fetch = fetch): PushSender =>
  async (to, { title, body, path }) => {
    const res = await http('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to,
        title,
        body,
        sound: 'default',
        priority: 'high',
        channelId: 'orders',
        data: { path },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Push answered ${res.status}`);
    const { data } = (await res.json()) as { data?: { status: string; details?: { error?: string } } };
    if (data?.status === 'ok') return 'sent';
    if (data?.details?.error === 'DeviceNotRegistered') return 'gone';
    throw new Error(`Push refused (${data?.details?.error ?? 'unknown'})`);
  };

/** One message to one person: a push if any of their phones takes it, otherwise an SMS when `sms` says so. */
export async function deliver(
  deps: Deps,
  account: Pick<AccountDoc, 'id' | 'phone'>,
  message: Message,
  { to, sms, smsEnd = '' }: { to: Role | 'all'; sms: boolean; smsEnd?: string },
): Promise<'push' | 'sms' | 'nowhere' | 'failed'> {
  const sessions = await Session.find({
    accountId: account.id,
    pushToken: { $exists: true },
    expiresAt: { $gt: new Date() },
    ...(to !== 'all' && { $or: [{ app: to }, { app: { $exists: false } }] }),
  });
  const push = async (token: string) => {
    try {
      if ((await deps.push(token, message)) === 'sent') return true;
      await Session.updateMany({ pushToken: token }, { $unset: { pushToken: 1 } });
    } catch (err) {
      await deps.report('push', err, { message: 'Push failed' });
    }
    return false;
  };
  const tokens = new Set(sessions.flatMap((s) => s.pushToken ?? []));
  if ((await Promise.all([...tokens].map(push))).includes(true)) return 'push';
  // Store reviewers' numbers may belong to nobody, or to somebody else.
  if (!sms || deps.env.REVIEW_LOGINS.some((r) => r.phone === account.phone))
    return tokens.size ? 'failed' : 'nowhere';
  try {
    await deps.sms.send(account.phone, `KIOSK: ${message.body}${smsEnd}`);
    return 'sms';
  } catch (err) {
    await deps.report('sms', err, { message: 'SMS failed' });
    return 'failed';
  }
}

/**
 * Push to every phone where they turned it on in the app meant by `to`, otherwise SMS when it matters enough to
 * pay for one. Each app has its own address for notifications, so a rider's job never lands in the customer app.
 * Never throws.
 */
export async function notify(
  deps: Deps,
  accountIds: string[],
  message: Message,
  options: { to: Role | 'all'; sms: boolean },
): Promise<void> {
  const accounts = await Account.find({ id: { $in: accountIds }, deletion: { $exists: false } });
  await Promise.all(accounts.map((account) => deliver(deps, account, message, options)));
}

/** The same, and kept in the app too, for whoever has notifications off or deleted the SMS. */
export async function remember(deps: Deps, accountId: string, app: Role, message: Message): Promise<void> {
  await Notice.create({ accountId, app, ...message });
  await notify(deps, [accountId], message, { to: app, sms: true });
}
