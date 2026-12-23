import type { Types } from 'mongoose';
import type { Deps } from '../app';
import { Account } from '../models/identity';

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

/** Push if they turned it on, otherwise SMS when it matters enough to pay for one. Never throws. */
export async function notify(
  deps: Deps,
  accountIds: Types.ObjectId[],
  message: Message,
  { sms }: { sms: boolean },
): Promise<void> {
  const accounts = await Account.find({ _id: { $in: accountIds }, deletion: { $exists: false } });
  await Promise.all(
    accounts.map(async (account) => {
      try {
        if (account.pushToken) {
          if ((await deps.push(account.pushToken, message)) === 'sent') return;
          await Account.updateOne(
            { _id: account._id, pushToken: account.pushToken },
            { $unset: { pushToken: 1 } },
          );
        }
      } catch (err) {
        await deps.report('push', err, { message: 'Push failed' });
      }
      // Store reviewers' numbers may belong to nobody, or to somebody else.
      if (sms && !deps.env.REVIEW_LOGINS.some((r) => r.phone === account.phone))
        await deps.sms
          .send(account.phone, `KIOSK: ${message.body}`)
          .catch((err: unknown) => deps.report('sms', err, { message: 'SMS failed' }));
    }),
  );
}
