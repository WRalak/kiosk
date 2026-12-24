import type { Role } from '@kiosk/shared-types';
import type { Types } from 'mongoose';
import type { Deps } from '../app';
import { Account, Session } from '../models/identity';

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

/**
 * Push to every phone where they turned it on in the app meant by `to`, otherwise SMS when it matters enough to
 * pay for one. Each app has its own address for notifications, so a rider's job never lands in the customer app.
 * Never throws.
 */
export async function notify(
  deps: Deps,
  accountIds: Types.ObjectId[],
  message: Message,
  { to, sms }: { to: Role | 'all'; sms: boolean },
): Promise<void> {
  const [accounts, sessions] = await Promise.all([
    Account.find({ _id: { $in: accountIds }, deletion: { $exists: false } }),
    Session.find({
      accountId: { $in: accountIds },
      pushToken: { $exists: true },
      expiresAt: { $gt: new Date() },
      ...(to !== 'all' && { $or: [{ app: to }, { app: { $exists: false } }] }),
    }),
  ]);
  const push = async (token: string) => {
    try {
      if ((await deps.push(token, message)) === 'sent') return true;
      await Session.updateMany({ pushToken: token }, { $unset: { pushToken: 1 } });
    } catch (err) {
      await deps.report('push', err, { message: 'Push failed' });
    }
    return false;
  };
  await Promise.all(
    accounts.map(async (account) => {
      const tokens = new Set(
        sessions.flatMap((s) => (s.accountId.equals(account._id) ? (s.pushToken ?? []) : [])),
      );
      if ((await Promise.all([...tokens].map(push))).includes(true)) return;
      // Store reviewers' numbers may belong to nobody, or to somebody else.
      if (sms && !deps.env.REVIEW_LOGINS.some((r) => r.phone === account.phone))
        await deps.sms
          .send(account.phone, `KIOSK: ${message.body}`)
          .catch((err: unknown) => deps.report('sms', err, { message: 'SMS failed' }));
    }),
  );
}
