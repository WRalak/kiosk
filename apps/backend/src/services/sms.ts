import type { Logger } from 'pino';
import type { Env } from '../env';

export interface SmsSender {
  send(phone: string, message: string): Promise<void>;
  /** Nothing is really sent, because no provider is set up. */
  off?: boolean;
}

export class AfricasTalkingSms implements SmsSender {
  constructor(private readonly config: { apiKey: string; username: string; senderId?: string | undefined }) {}

  async send(phone: string, message: string): Promise<void> {
    const host =
      this.config.username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
    const form = new URLSearchParams({ username: this.config.username, to: `+${phone}`, message });
    if (this.config.senderId) form.set('from', this.config.senderId);
    const res = await fetch(`https://${host}/version1/messaging`, {
      method: 'POST',
      headers: { apiKey: this.config.apiKey, Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Africa's Talking answered ${res.status}`);
    // It answers 201 even when the message was refused; the real result is per recipient.
    const body = (await res.json()) as { SMSMessageData?: { Recipients?: { statusCode?: number }[] } };
    const status = body.SMSMessageData?.Recipients?.[0]?.statusCode;
    if (status === undefined || status < 100 || status > 102)
      throw new Error(`Africa's Talking refused the message (${status ?? 'no recipient'})`);
  }
}

export function createSms(env: Env, logger: Logger): SmsSender {
  if (env.AT_API_KEY && env.AT_USERNAME)
    return new AfricasTalkingSms({
      apiKey: env.AT_API_KEY,
      username: env.AT_USERNAME,
      senderId: env.AT_SENDER_ID,
    });
  // Unreachable in production, where the settings are required. The text is not logged: it may hold a code.
  return { off: true, send: async () => logger.info('SMS not sent: no provider configured') };
}
