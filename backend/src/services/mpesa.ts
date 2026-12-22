import type { Env } from '../env';
import { Payment } from '../models/payments';

export interface StkRequest {
  phone: string;
  amount: number;
  /** Shown on the customer's phone, for example K-2051. */
  reference: string;
}

/** `pending` also covers "Safaricom isn't sure yet": nothing is decided until it is. */
export type StkResult = { state: 'pending' } | { state: 'confirmed' } | { state: 'failed'; code: string };

export interface Mpesa {
  push(request: StkRequest): Promise<{ checkoutRequestId: string; merchantRequestId?: string }>;
  query(checkoutRequestId: string): Promise<StkResult>;
  /** Sends money. The result arrives later at the result URL. */
  pay(request: PayRequest): Promise<{ conversationId: string }>;
}

export interface PayRequest {
  /** Ours, new for each try. Safaricom refuses the same one twice. */
  requestId: string;
  channel: 'b2c' | 'till' | 'paybill';
  to: string;
  amount: number;
  reference: string;
}

/** Safaricom said no, so no money moved. Any other error leaves that unknown. */
export class PayRefused extends Error {}

/** Safaricom said no, so no prompt reached the phone. Any other error leaves that unknown. */
export class PushRefused extends Error {}

/** YYYYMMDDHHmmss in Kenyan time. */
const timestamp = (now = new Date()) =>
  new Date(now.getTime() + 3 * 3_600_000).toISOString().replace(/\D/g, '').slice(0, 14);

const STILL_PROCESSING = ['500.001.1001', '4999'];

export class Daraja implements Mpesa {
  private token: { value: string; expiresAt: number } | undefined;

  constructor(
    private readonly config: {
      live: boolean;
      key: string;
      secret: string;
      shortcode: string;
      passkey: string;
      callbackUrl: string;
      payouts?: {
        initiator: string;
        credential: string;
        shortcode: string;
        resultUrl: string;
        timeoutUrl: string;
      };
    },
    private readonly http: typeof fetch = fetch,
  ) {}

  private get host() {
    return this.config.live ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const basic = Buffer.from(`${this.config.key}:${this.config.secret}`).toString('base64');
    const res = await this.http(`${this.host}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${basic}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new PushRefused(`Daraja sign-in answered ${res.status}`);
    const body = (await res.json()) as { access_token: string; expires_in: string | number };
    this.token = { value: body.access_token, expiresAt: Date.now() + (Number(body.expires_in) - 60) * 1000 };
    return this.token.value;
  }

  /** Only proves that the key and secret work. */
  async login(): Promise<void> {
    await this.accessToken();
  }

  private stk(path: string, extra: object) {
    const { shortcode, passkey } = this.config;
    const Timestamp = timestamp();
    return this.call(path, {
      BusinessShortCode: shortcode,
      Password: Buffer.from(`${shortcode}${passkey}${Timestamp}`).toString('base64'),
      Timestamp,
      ...extra,
    });
  }

  private async call(path: string, body: object): Promise<{ ok: boolean; body: Record<string, unknown> }> {
    const res = await this.http(`${this.host}/mpesa/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this.accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401) this.token = undefined;
    return { ok: res.ok, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  }

  async push({ phone, amount, reference }: StkRequest) {
    const { ok, body } = await this.stk('stkpush/v1/processrequest', {
      TransactionType: 'CustomerPayBillOnline',
      Amount: amount,
      PartyA: phone,
      PartyB: this.config.shortcode,
      PhoneNumber: phone,
      CallBackURL: this.config.callbackUrl,
      AccountReference: reference.slice(0, 12),
      TransactionDesc: 'KIOSK order',
    });
    if (!ok || String(body.ResponseCode) !== '0' || typeof body.CheckoutRequestID !== 'string')
      throw new PushRefused(`Daraja refused the prompt (${String(body.errorCode ?? body.ResponseCode)})`);
    return {
      checkoutRequestId: body.CheckoutRequestID,
      merchantRequestId: String(body.MerchantRequestID ?? ''),
    };
  }

  /** Phones are paid by B2C, Tills and Paybills by B2B. */
  async pay({ requestId, channel, to, amount, reference }: PayRequest) {
    const { payouts } = this.config;
    if (!payouts) throw new PayRefused('Payouts aren’t set up: the Daraja initiator is missing.');
    const common = {
      SecurityCredential: payouts.credential,
      Amount: amount,
      PartyA: payouts.shortcode,
      PartyB: to,
      Remarks: reference,
      QueueTimeOutURL: payouts.timeoutUrl,
      ResultURL: payouts.resultUrl,
    };
    const { ok, body } =
      channel === 'b2c'
        ? await this.call('b2c/v3/paymentrequest', {
            ...common,
            OriginatorConversationID: requestId,
            InitiatorName: payouts.initiator,
            CommandID: 'BusinessPayment',
            Occasion: '',
          })
        : await this.call('b2b/v1/paymentrequest', {
            ...common,
            Initiator: payouts.initiator,
            CommandID: channel === 'till' ? 'BusinessBuyGoods' : 'BusinessPayBill',
            SenderIdentifierType: '4',
            RecieverIdentifierType: channel === 'till' ? '2' : '4',
            AccountReference: reference,
          });
    if (ok && String(body.ResponseCode) === '0' && typeof body.ConversationID === 'string')
      return { conversationId: body.ConversationID };
    // Only a clear refusal is safe to try again.
    const code = body.errorCode ?? body.ResponseCode;
    if (code === undefined || String(code).startsWith('500'))
      throw new Error(`Daraja gave no clear answer (${String(code)})`);
    throw new PayRefused(
      String(body.errorMessage ?? body.ResponseDescription ?? `Refused (${String(code)})`),
    );
  }

  async query(checkoutRequestId: string): Promise<StkResult> {
    const { ok, body } = await this.stk('stkpushquery/v1/query', { CheckoutRequestID: checkoutRequestId });
    const code = body.ResultCode === undefined ? undefined : String(body.ResultCode);
    // Never confirm unless the answer is a success about this very payment.
    if (!ok || code === undefined || STILL_PROCESSING.includes(code)) return { state: 'pending' };
    if (code !== '0') return { state: 'failed', code };
    return body.CheckoutRequestID === checkoutRequestId && String(body.ResponseCode) === '0'
      ? { state: 'confirmed' }
      : { state: 'pending' };
  }
}

/** No money moves: the test buttons on the payment screen decide what "Safaricom" says. */
export const simulator: Mpesa = {
  push: async () => ({ checkoutRequestId: `sim_${crypto.randomUUID()}`, merchantRequestId: 'simulated' }),
  query: async (checkoutRequestId) => {
    const payment = await Payment.findOne({ checkoutRequestId, simulated: true });
    if (payment?.simulatedOutcome === 'paid') return { state: 'confirmed' };
    if (payment?.simulatedOutcome === 'wrong_pin') return { state: 'failed', code: '2001' };
    return { state: 'pending' };
  },
  pay: async () => {
    throw new PayRefused('Simulated payouts are settled by the payout service.');
  },
};

export function createMpesa(env: Env): Mpesa | null {
  const { DARAJA_CONSUMER_KEY, DARAJA_CONSUMER_SECRET, DARAJA_SHORTCODE, DARAJA_PASSKEY } = env;
  const { DARAJA_CALLBACK_BASE_URL, MPESA_CALLBACK_SECRET } = env;
  if (
    !DARAJA_CONSUMER_KEY ||
    !DARAJA_CONSUMER_SECRET ||
    !DARAJA_SHORTCODE ||
    !DARAJA_PASSKEY ||
    !DARAJA_CALLBACK_BASE_URL ||
    !MPESA_CALLBACK_SECRET
  )
    return null;
  const url = (path: string) =>
    `${DARAJA_CALLBACK_BASE_URL.replace(/\/$/, '')}/v1/payments/mpesa/${path}/${MPESA_CALLBACK_SECRET}`;
  const { DARAJA_INITIATOR: initiator, DARAJA_SECURITY_CREDENTIAL: credential } = env;
  return new Daraja({
    live: env.DARAJA_ENV === 'production',
    key: DARAJA_CONSUMER_KEY,
    secret: DARAJA_CONSUMER_SECRET,
    shortcode: DARAJA_SHORTCODE,
    passkey: DARAJA_PASSKEY,
    callbackUrl: url('callback'),
    ...(initiator &&
      credential && {
        payouts: {
          initiator,
          credential,
          shortcode: env.DARAJA_PAYOUT_SHORTCODE ?? DARAJA_SHORTCODE,
          resultUrl: url('result'),
          timeoutUrl: url('timeout'),
        },
      }),
  });
}
