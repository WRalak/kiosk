import type { CountryCode, CurrencyCode, PaymentMethod, PaymentProvider } from '@kiosk/shared-types';
import { COUNTRIES, PAYMENT_PROVIDERS } from '@kiosk/shared-types';
import { createHmac } from 'node:crypto';
import type { Deps } from '../app';
import type { Env } from '../env';
import { countryNow } from '../country';
import { safeEqual } from './crypto';
import { PushRefused } from './mpesa';

/**
 * One way of taking money. Whatever the provider, the rules are the same: `start` asks for the money, and an order is
 * only paid once `check` has asked the provider itself and the amount and currency agree. A message from outside is
 * only ever a reason to go and check.
 */
export interface Gateway {
  /**
   * The name this payment will have with the provider, where KIOSK is the one who chooses it. It is saved before the
   * provider is asked, so money can't arrive for a payment nobody wrote down. Daraja chooses its own.
   */
  newId?(reference: string): string;
  start(request: StartRequest): Promise<Started>;
  check(reference: string): Promise<Checked>;
}
export interface StartRequest {
  method: PaymentMethod;
  /** The whole number, such as 254712345678. */
  phone: string;
  email: string;
  /** In the smallest unit KIOSK counts in that currency. */
  amount: number;
  currency: CurrencyCode;
  /** Shown to the customer, for example K-2051. */
  reference: string;
  /** From `newId`, if the provider has one. */
  id?: string;
}
export interface Started {
  checkoutRequestId: string;
  merchantRequestId?: string;
  /** A page of the provider's, where the customer finishes paying. */
  checkoutUrl?: string;
}
export type Checked =
  | { state: 'pending' }
  | { state: 'failed'; code: string }
  /** The provider's own receipt, and what it says it took, where it tells us. */
  | { state: 'confirmed'; receipt?: string; amount?: number; currency?: string };

type Http = typeof fetch;
type Json = Record<string, unknown>;
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((v, key) => (v as Json | null | undefined)?.[key], value);
const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const TIMEOUT = 20_000;

/** Signs in once and keeps the key until shortly before it runs out. */
class Token {
  private held: { value: string; until: number } | undefined;
  constructor(private readonly fetchNew: () => Promise<{ value: string; seconds: number }>) {}
  async get(): Promise<string> {
    if (!this.held || this.held.until <= Date.now()) {
      const { value, seconds } = await this.fetchNew();
      this.held = { value, until: Date.now() + (seconds - 60) * 1000 };
    }
    return this.held.value;
  }
  forget() {
    this.held = undefined;
  }
}

/** Airtel Money, by Airtel Africa's Collection API: a prompt on the phone, then an enquiry. */
export class Airtel implements Gateway {
  private readonly token: Token;
  constructor(
    private readonly config: { live: boolean; id: string; secret: string; country: CountryCode },
    private readonly http: Http = fetch,
  ) {
    this.token = new Token(async () => {
      const res = await this.http(`${this.host}/auth/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: config.id,
          client_secret: config.secret,
          grant_type: 'client_credentials',
        }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!res.ok) throw new PushRefused(`Airtel sign-in answered ${res.status}`);
      const body = (await res.json()) as { access_token: string; expires_in: string | number };
      return { value: body.access_token, seconds: Number(body.expires_in) };
    });
  }
  private get host() {
    return this.config.live ? 'https://openapi.airtel.africa' : 'https://openapiuat.airtel.africa';
  }
  private async call(method: string, path: string, body?: object) {
    const { country } = this.config;
    const res = await this.http(this.host + path, {
      method,
      headers: {
        Authorization: `Bearer ${await this.token.get()}`,
        'X-Country': country,
        'X-Currency': COUNTRIES[country].currency.code,
        Accept: '*/*',
        ...(body && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.status === 401) this.token.forget();
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as Json };
  }

  newId() {
    return crypto.randomUUID().replaceAll('-', '');
  }

  async start({ phone, amount, currency, reference, id = this.newId() }: StartRequest): Promise<Started> {
    const { country } = this.config;
    const { phone: rule, currency: money } = COUNTRIES[country];
    const { ok, status, body } = await this.call('POST', '/merchant/v1/payments/', {
      reference: reference.replace(/[^A-Za-z0-9]/g, ''),
      // Airtel wants the number without the country's prefix.
      subscriber: { country, currency, msisdn: phone.slice(rule.prefix.length) },
      transaction: { amount: amount / money.minor, country, currency, id },
    });
    if (ok && at(body, 'status', 'success') === true) return { checkoutRequestId: id };
    if (status >= 500) throw new Error(`Airtel answered ${status}`);
    throw new PushRefused(
      `Airtel refused the prompt (${text(at(body, 'status', 'response_code')) || status})`,
    );
  }

  async check(id: string): Promise<Checked> {
    const { ok, body } = await this.call('GET', `/standard/v1/payments/${encodeURIComponent(id)}`);
    const paid = at(body, 'data', 'transaction');
    if (!ok || !paid) return { state: 'pending' };
    const status = at(paid, 'status');
    if (status === 'TS' && text(at(paid, 'id')) === id)
      return { state: 'confirmed', receipt: text(at(paid, 'airtel_money_id')) };
    if (status === 'TF' || status === 'TE')
      return { state: 'failed', code: text(at(body, 'status', 'response_code')) || text(status) };
    return { state: 'pending' };
  }
}

/** MTN MoMo's Collections API: a request to pay on the phone, then its status. Each country has its own account. */
export class Mtn implements Gateway {
  private readonly token: Token;
  constructor(
    private readonly config: {
      live: boolean;
      key: string;
      user: string;
      secret: string;
      country: CountryCode;
    },
    private readonly http: Http = fetch,
  ) {
    this.token = new Token(async () => {
      const res = await this.http(`${this.host}/collection/token/`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${config.user}:${config.secret}`).toString('base64')}`,
          'Ocp-Apim-Subscription-Key': config.key,
        },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (!res.ok) throw new PushRefused(`MTN sign-in answered ${res.status}`);
      const body = (await res.json()) as { access_token: string; expires_in: string | number };
      return { value: body.access_token, seconds: Number(body.expires_in) };
    });
  }
  private get host() {
    return this.config.live ? 'https://proxy.momoapi.mtn.com' : 'https://sandbox.momodeveloper.mtn.com';
  }
  private async call(method: string, path: string, extra: Record<string, string> = {}, body?: object) {
    const res = await this.http(this.host + path, {
      method,
      headers: {
        Authorization: `Bearer ${await this.token.get()}`,
        'Ocp-Apim-Subscription-Key': this.config.key,
        'X-Target-Environment': this.config.live
          ? `mtn${COUNTRIES[this.config.country].name.toLowerCase()}`
          : 'sandbox',
        ...extra,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.status === 401) this.token.forget();
    return res;
  }

  newId() {
    return crypto.randomUUID();
  }

  async start({ phone, amount, currency, reference, id = this.newId() }: StartRequest): Promise<Started> {
    const res = await this.call(
      'POST',
      '/collection/v1_0/requesttopay',
      { 'X-Reference-Id': id },
      {
        amount: String(amount / COUNTRIES[this.config.country].currency.minor),
        // MTN's test system only knows euros.
        currency: this.config.live ? currency : 'EUR',
        externalId: reference,
        payer: { partyIdType: 'MSISDN', partyId: phone },
        payerMessage: `KIOSK ${reference}`,
        payeeNote: reference,
      },
    );
    if (res.status === 202) return { checkoutRequestId: id };
    if (res.status >= 500) throw new Error(`MTN answered ${res.status}`);
    throw new PushRefused(`MTN refused the prompt (${res.status})`);
  }

  async check(id: string): Promise<Checked> {
    const res = await this.call('GET', `/collection/v1_0/requesttopay/${encodeURIComponent(id)}`);
    if (!res.ok) return { state: 'pending' };
    const body = (await res.json().catch(() => ({}))) as Json;
    if (body.status === 'SUCCESSFUL')
      return {
        state: 'confirmed',
        receipt: text(body.financialTransactionId),
        amount: Math.round(Number(body.amount) * COUNTRIES[this.config.country].currency.minor),
        ...(this.config.live && { currency: text(body.currency) }),
      };
    if (body.status === 'FAILED')
      return { state: 'failed', code: text(at(body, 'reason', 'code')) || text(body.reason) || 'FAILED' };
    return { state: 'pending' };
  }
}

/** Paystack: cards, bank transfers and USSD on its own page, so card numbers never touch KIOSK. */
export class Paystack implements Gateway {
  constructor(
    private readonly config: { secret: string; country: CountryCode },
    private readonly http: Http = fetch,
  ) {}
  private async call(method: string, path: string, body?: object) {
    const res = await this.http(`https://api.paystack.co${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.config.secret}`, 'Content-Type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as Json };
  }
  /** Paystack always counts in hundredths. */
  private get hundredths() {
    return 100 / COUNTRIES[this.config.country].currency.minor;
  }

  newId(reference: string) {
    return `${reference.replace(/[^A-Za-z0-9]/g, '')}-${crypto.randomUUID()}`;
  }

  async start({
    method,
    email,
    amount,
    currency,
    reference,
    id: name = this.newId(reference),
  }: StartRequest): Promise<Started> {
    const channel = { card: 'card', bank: 'bank_transfer', ussd: 'ussd', telecel: 'mobile_money' };
    const { ok, status, body } = await this.call('POST', '/transaction/initialize', {
      email,
      amount: amount * this.hundredths,
      currency,
      reference: name,
      channels: [channel[method as keyof typeof channel]],
      metadata: { order: reference },
    });
    const id = at(body, 'data', 'reference');
    const url = at(body, 'data', 'authorization_url');
    if (ok && id === name && typeof url === 'string' && url.startsWith('https://'))
      return { checkoutRequestId: name, checkoutUrl: url };
    if (status >= 500) throw new Error(`Paystack answered ${status}`);
    throw new PushRefused(`Paystack refused the payment (${status})`);
  }

  async check(reference: string): Promise<Checked> {
    const { ok, body } = await this.call('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
    const paid = body.data;
    if (!ok || !paid || at(paid, 'reference') !== reference) return { state: 'pending' };
    const status = at(paid, 'status');
    if (status === 'success')
      return {
        state: 'confirmed',
        receipt: text(at(paid, 'id')),
        amount: Number(at(paid, 'amount')) / this.hundredths,
        currency: text(at(paid, 'currency')),
      };
    // "abandoned" only means they haven't finished yet; the sweeper decides when that is too long.
    if (status === 'failed' || status === 'reversed') return { state: 'failed', code: text(status) };
    return { state: 'pending' };
  }

  /** Paystack signs each message with the secret key. */
  signed(raw: Buffer, signature: string): boolean {
    return safeEqual(createHmac('sha512', this.config.secret).update(raw).digest('hex'), signature);
  }
}

export type Gateways = Partial<Record<`${Exclude<PaymentProvider, 'mpesa'>}:${CountryCode}`, Gateway>>;

/** Only what has real settings. A provider without them stays off, and nothing stands in for it in production. */
export function createGateways(env: Env): Gateways {
  const live = env.KIOSK_ENV === 'production';
  const made: Gateways = {};
  for (const country of Object.values(COUNTRIES)) {
    const uses = new Set(Object.values(country.payments));
    const { code } = country;
    if (uses.has('airtel') && env.AIRTEL_COUNTRIES.includes(code))
      made[`airtel:${code}`] = new Airtel({
        live,
        id: env.AIRTEL_CLIENT_ID!,
        secret: env.AIRTEL_CLIENT_SECRET!,
        country: code,
      });
    if (code === 'UG' || code === 'RW' || code === 'GH') {
      const key = env[`MTN_SUBSCRIPTION_KEY_${code}`];
      const user = env[`MTN_API_USER_${code}`];
      const secret = env[`MTN_API_KEY_${code}`];
      if (key && user && secret) made[`mtn:${code}`] = new Mtn({ live, key, user, secret, country: code });
    }
    if (code === 'KE' || code === 'GH' || code === 'NG') {
      const secret = env[`PAYSTACK_SECRET_KEY_${code}`];
      if (secret) made[`paystack:${code}`] = new Paystack({ secret, country: code });
    }
  }
  return made;
}

/** The provider for the country being worked in, or nothing if it isn't set up. */
export function gatewayFor(
  deps: Pick<Deps, 'mpesa' | 'gateways'>,
  provider: PaymentProvider,
): Gateway | null {
  const country = countryNow();
  if (provider !== 'mpesa') return deps.gateways[`${provider}:${country}`] ?? null;
  const { mpesa } = deps;
  // Daraja is Safaricom's, in Kenya only. M-Pesa in Tanzania is Vodacom's, with another API.
  if (!mpesa || country !== 'KE') return null;
  return {
    start: ({ phone, amount, reference }) => mpesa.push({ phone, amount, reference }),
    check: (id) => mpesa.query(id),
  };
}
export const isProvider = (name: string): name is PaymentProvider =>
  (PAYMENT_PROVIDERS as readonly string[]).includes(name);
