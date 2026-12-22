import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type Deps } from '../src/app';
import { Address } from '../src/models/commerce';
import { Business, Order, Product } from '../src/models/marketplace';
import { Payment, Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { Daraja, PushRefused, type PayRequest, type StkResult } from '../src/services/mpesa';
import { sweepPayments } from '../src/services/payments';
import { productionEnv, signIn, testDeps, type Client } from './helpers';

const SECRET = 'callback-secret-callback-secret-1234';
const phone = '0712345678';

/** Stands in for Safaricom: prompts it has sent, and what it will say about each. */
function fakeMpesa() {
  const answers = new Map<string, StkResult>();
  let n = 0;
  return {
    answers,
    push: vi.fn(async (_request: { phone: string; amount: number; reference: string }) => {
      const checkoutRequestId = `ws_CO_${++n}`;
      answers.set(checkoutRequestId, { state: 'pending' });
      return { checkoutRequestId, merchantRequestId: `m${n}` };
    }),
    pay: vi.fn(async (_request: PayRequest) => ({ conversationId: `AG_${++n}` })),
    query: vi.fn(async (id: string): Promise<StkResult> => answers.get(id) ?? { state: 'pending' }),
  };
}

let mpesa: ReturnType<typeof fakeMpesa>;
let deps: Deps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let work: Promise<unknown>[] = [];

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const place = async (paymentMethod = 'mpesa'): Promise<string> => {
  const business = (await Business.findOne({ name: /Swahili/ }))!;
  const product = (await Product.findOne({ name: 'Beef Biryani' }))!;
  const res = await amina
    .call('post', '/v1/customer/orders', {
      clientKey: randomUUID(),
      businessId: business.id,
      items: [{ productId: product.id, qty: 1 }],
      fulfilment: 'delivery',
      addressId: (await Address.findOne())!.id,
      paymentMethod,
    })
    .expect(201);
  return res.body.id;
};
const stk = (orderId: string, extra = {}) =>
  amina.call('post', '/v1/payments/mpesa/stk', { orderId, ...extra });
const status = async (orderId: string) =>
  (await amina.call('get', `/v1/payments/${orderId}/status`).expect(200)).body;
const callback = async (
  id: string,
  { receipt = 'TLK4H7XQ2M', amount = 645, code = 0, secret = SECRET } = {},
) => {
  const res = await request(app)
    .post(`/v1/payments/mpesa/callback/${secret}`)
    .send({
      Body: {
        stkCallback: {
          MerchantRequestID: 'm1',
          CheckoutRequestID: id,
          ResultCode: code,
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: amount },
              { Name: 'MpesaReceiptNumber', Value: receipt },
              { Name: 'Balance' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    });
  await Promise.all(work.splice(0));
  return res;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00Z') });
  mpesa = fakeMpesa();
  work = [];
  const base = testDeps({ MPESA_CALLBACK_SECRET: SECRET });
  deps = {
    ...base,
    mpesa,
    background: (p, label) => {
      work.push(p);
      base.background(p, label);
    },
  };
  app = createApp(deps);
  await seed(deps.vault);
  amina = await signIn(app, phone);
  return () => vi.useRealTimers();
});

describe('paying by M-Pesa', () => {
  it('charges the order’s own total, and is paid only after STK Query says so', async () => {
    const id = await place();
    const started = await stk(id, { amount: 1 });
    expect(started.status).toBe(400);
    const sent = await stk(id, { phone: '0110 123 456' }).expect(200);
    expect(sent.body).toMatchObject({ paymentStatus: 'processing', amount: 645, simulated: false });
    expect(mpesa.push).toHaveBeenCalledWith({ phone: '254110123456', amount: 645, reference: 'K-1001' });

    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    expect((await callback('ws_CO_1')).body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    expect(await status(id)).toMatchObject({ paymentStatus: 'paid', receipt: 'TLK4H7XQ2M', waitUntil: null });
  });

  it('is found by polling when the callback never comes', async () => {
    const id = await place();
    await stk(id).expect(200);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    vi.setSystemTime(Date.now() + 6000);
    expect(await status(id)).toMatchObject({ paymentStatus: 'paid', receipt: null });
    // A late callback still adds the receipt.
    await callback('ws_CO_1');
    expect((await status(id)).receipt).toBe('TLK4H7XQ2M');
  });

  it('asks Safaricom at most once every five seconds, however often the app polls', async () => {
    const id = await place();
    await stk(id).expect(200);
    mpesa.query.mockClear();
    vi.setSystemTime(Date.now() + 6000);
    await Promise.all(Array.from({ length: 5 }, () => status(id)));
    expect(mpesa.query).toHaveBeenCalledTimes(1);
  });

  it('explains a failure and allows another try', async () => {
    const id = await place();
    await stk(id).expect(200);
    mpesa.answers.set('ws_CO_1', { state: 'failed', code: '2001' });
    await callback('ws_CO_1', { code: 2001 });
    expect(await status(id)).toMatchObject({ paymentStatus: 'failed', message: 'The M-Pesa PIN was wrong.' });
    await stk(id).expect(200);
    mpesa.answers.set('ws_CO_2', { state: 'confirmed' });
    await callback('ws_CO_2');
    expect((await status(id)).paymentStatus).toBe('paid');
    await stk(id).expect(409);
  });

  it('sends one prompt for two taps', async () => {
    const id = await place();
    const taps = await Promise.all([stk(id), stk(id), stk(id)]);
    expect(taps.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(mpesa.push).toHaveBeenCalledTimes(1);
  });

  it('won’t pay, check or simulate someone else’s order', async () => {
    const id = await place();
    const other = await signIn(app, '0700000009');
    await other.call('post', '/v1/payments/mpesa/stk', { orderId: id }).expect(404);
    await other.call('get', `/v1/payments/${id}/status`).expect(404);
    await other.call('post', `/v1/payments/${id}/cash`).expect(404);
    expect(mpesa.push).not.toHaveBeenCalled();
  });
});

describe('callbacks', () => {
  it('ignores repeats', async () => {
    const id = await place();
    await stk(id);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    await Promise.all([1, 2, 3, 4].map(() => callback('ws_CO_1')));
    await callback('ws_CO_1', { receipt: 'ZZZZZZZZZZ' });
    expect(await Payment.countDocuments()).toBe(1);
    expect(await Refund.countDocuments()).toBe(0);
    expect(await status(id)).toMatchObject({ paymentStatus: 'paid', receipt: 'TLK4H7XQ2M' });
  });

  it('never believes a forged success', async () => {
    const id = await place();
    await stk(id);
    expect((await callback('ws_CO_1', { secret: 'x'.repeat(36) })).status).toBe(404);
    // Right address, right id, but Safaricom has no such payment.
    await callback('ws_CO_1');
    expect((await status(id)).paymentStatus).toBe('processing');
    mpesa.answers.set('ws_CO_1', { state: 'failed', code: '1032' });
    vi.setSystemTime(Date.now() + 6000);
    expect(await status(id)).toMatchObject({ paymentStatus: 'failed', receipt: null });
    await callback('ws_made_up');
    expect(await Payment.countDocuments()).toBe(1);
  });

  it('takes a payment Safaricom first called failed, once it confirms it', async () => {
    const orderId = await place();
    await stk(orderId).expect(200);
    mpesa.answers.set('ws_CO_1', { state: 'failed', code: '1037' });
    await callback('ws_CO_1', { code: 1037 });
    expect((await status(orderId)).paymentStatus).toBe('failed');
    // A forged success changes nothing while Safaricom still says no.
    await callback('ws_CO_1');
    expect((await status(orderId)).paymentStatus).toBe('failed');
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    await callback('ws_CO_1');
    expect((await status(orderId)).paymentStatus).toBe('paid');
  });

  it('ignores a receipt whose amount is wrong or that was used before', async () => {
    const first = await place();
    await stk(first);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    await callback('ws_CO_1', { amount: 1 });
    expect(await status(first)).toMatchObject({ paymentStatus: 'paid', receipt: null });

    const second = await place();
    await stk(second);
    mpesa.answers.set('ws_CO_2', { state: 'confirmed' });
    await callback('ws_CO_2');
    const third = await place();
    await stk(third);
    mpesa.answers.set('ws_CO_3', { state: 'confirmed' });
    await callback('ws_CO_3');
    expect(await Payment.countDocuments({ mpesaReceipt: 'TLK4H7XQ2M' })).toBe(1);
  });

  it('answers 200 to rubbish without storing it', async () => {
    const res = await request(app).post(`/v1/payments/mpesa/callback/${SECRET}`).send({ hello: 'world' });
    expect(res.status).toBe(200);
    await Promise.all(work);
    expect(await Payment.countDocuments()).toBe(0);
  });

  it('keeps real money it can’t match, for staff to sort out', async () => {
    const id = await place();
    mpesa.push.mockRejectedValueOnce(new Error('timed out'));
    await stk(id).expect(502);
    expect((await status(id)).paymentStatus).toBe('processing');
    mpesa.answers.set('ws_lost', { state: 'confirmed' });
    await callback('ws_lost');
    await callback('ws_lost');
    const saved = await Payment.find();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ status: 'confirmed', amount: 645, mpesaReceipt: 'TLK4H7XQ2M' });
    expect(saved[0]!.orderId).toBeUndefined();
  });
});

describe('waiting, expiry and late money', () => {
  it('blocks a second prompt for a minute, then allows one', async () => {
    const id = await place();
    await stk(id).expect(200);
    const early = await stk(id).expect(409);
    expect(early.body.error).toMatchObject({ code: 'PROMPT_SENT', retryAfter: 60 });
    vi.setSystemTime(Date.now() + 61_000);
    await stk(id).expect(200);
    expect((await Payment.find().sort({ _id: 1 })).map((p) => p.status)).toEqual(['expired', 'pending']);
  });

  it('opens a refund if both prompts end up paid', async () => {
    const id = await place();
    await stk(id);
    vi.setSystemTime(Date.now() + 61_000);
    await stk(id);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    mpesa.answers.set('ws_CO_2', { state: 'confirmed' });
    await callback('ws_CO_1', { receipt: 'AAAAAAAAAA' });
    await callback('ws_CO_2', { receipt: 'BBBBBBBBBB' });
    expect((await status(id)).paymentStatus).toBe('paid');
    expect(await Refund.find()).toMatchObject([{ amount: 645, status: 'requested' }]);
  });

  it('opens a refund if the money arrives after the order was cancelled', async () => {
    const id = await place();
    await stk(id);
    await amina.call('post', `/v1/customer/orders/${id}/cancel`).expect(200);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    await callback('ws_CO_1');
    expect((await Order.findById(id))!).toMatchObject({ status: 'cancelled', paymentStatus: 'processing' });
    expect(await Refund.countDocuments()).toBe(1);
  });

  it('switches to cash, and back to paid if the prompt was answered after all', async () => {
    const id = await place();
    await stk(id);
    const cash = await amina.call('post', `/v1/payments/${id}/cash`).expect(200);
    expect(cash.body).toMatchObject({ paymentMethod: 'cash', paymentStatus: 'unpaid' });
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    await callback('ws_CO_1');
    expect(await status(id)).toMatchObject({ paymentMethod: 'mpesa', paymentStatus: 'paid' });
    await amina.call('post', `/v1/payments/${id}/cash`).expect(409);
  });

  it('is swept up after two minutes', async () => {
    const paid = await place();
    const dead = await place();
    const silent = await place();
    for (const id of [paid, dead, silent]) await stk(id).expect(200);
    mpesa.answers.set('ws_CO_1', { state: 'confirmed' });
    mpesa.answers.set('ws_CO_2', { state: 'failed', code: '1037' });
    await sweepPayments(deps);
    expect((await Order.findById(paid))!.paymentStatus).toBe('processing');
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await sweepPayments(deps);
    const states = async () =>
      Promise.all([paid, dead, silent].map(async (id) => (await Order.findById(id))!.paymentStatus));
    expect(await states()).toEqual(['paid', 'failed', 'processing']);
    vi.setSystemTime(Date.now() + 9 * 60_000);
    await sweepPayments(deps);
    expect(await states()).toEqual(['paid', 'failed', 'failed']);
  });

  it('frees an order when Safaricom never answered the push', async () => {
    const id = await place();
    mpesa.push.mockRejectedValueOnce(new Error('timed out'));
    await stk(id).expect(502);
    await stk(id).expect(409);
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await sweepPayments(deps);
    await stk(id).expect(200);
    mpesa.push.mockRejectedValueOnce(new PushRefused('no'));
    const next = await place();
    await stk(next).expect(502);
    await stk(next).expect(200);
  });

  it('cancels an order still unpaid after 30 minutes and returns its stock', async () => {
    const mpesaOrder = await place();
    const cashOrder = await place('cash');
    await Order.collection.updateMany({}, { $set: { createdAt: ago(31) } });
    await sweepPayments(deps);
    expect((await Order.findById(mpesaOrder))!.status).toBe('cancelled');
    expect((await Order.findById(cashOrder))!.status).toBe('pending');
    expect((await Product.findOne({ name: 'Beef Biryani' }))!.stock).toBe(29);
  });
});

describe('simulated payments', () => {
  it('work without Daraja, and the test buttons refuse real payments', async () => {
    const id = await place();
    await stk(id);
    await amina.call('post', `/v1/payments/${id}/simulate`, { outcome: 'paid' }).expect(409);

    deps.mpesa = null;
    const test = await place();
    expect((await stk(test).expect(200)).body.simulated).toBe(true);
    const wrong = await amina.call('post', `/v1/payments/${test}/simulate`, { outcome: 'wrong_pin' });
    expect(wrong.body.paymentStatus).toBe('failed');
    await stk(test).expect(200);
    const paid = await amina.call('post', `/v1/payments/${test}/simulate`, { outcome: 'paid' }).expect(200);
    expect(paid.body).toMatchObject({ paymentStatus: 'paid', receipt: expect.stringMatching(/^SIM/) });
  });

  it('are the only kind a store reviewer can make in production', async () => {
    const REVIEW_LOGINS = JSON.stringify([{ phone, code: '135790', expiresAt: '2030-01-01T00:00:00Z' }]);
    await Business.updateMany({}, { $set: { review: true } });
    const production = createApp({ ...testDeps({ REVIEW_LOGINS }, productionEnv), mpesa });
    const send = (path: string, body: object) => request(production).post(path).send(body);
    await send('/v1/auth/otp', { phone }).expect(200);
    const { token } = (await send('/v1/auth/verify', { phone, code: '135790' }).expect(200)).body;
    const id = await (async () => {
      const real = amina;
      amina = {
        ...real,
        call: (method, path, body) =>
          request(production)[method](path).set('Authorization', `Bearer ${token}`).send(body),
      };
      return place();
    })();
    expect((await stk(id).expect(200)).body.simulated).toBe(true);
    expect(mpesa.push).not.toHaveBeenCalled();
  });
});

describe('Daraja', () => {
  const client = (replies: { status?: number; body: object }[]) => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const http = (async (url: string, init?: { body?: string }) => {
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : {} });
      const reply = url.includes('/oauth/')
        ? { body: { access_token: 't', expires_in: '3599' } }
        : replies.shift()!;
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
    }) as unknown as typeof fetch;
    const config = {
      live: false,
      key: 'k',
      secret: 's',
      shortcode: '174379',
      passkey: 'pass',
      callbackUrl: 'https://x.test/cb',
    };
    return { calls, daraja: new Daraja(config, http) };
  };

  it('signs the request with Kenyan time and reuses its token', async () => {
    const ok = { body: { ResponseCode: '0', CheckoutRequestID: 'ws_1', MerchantRequestID: 'm' } };
    const { calls, daraja } = client([ok, ok]);
    await daraja.push({ phone: '254712345678', amount: 950, reference: 'K-2051' });
    await daraja.push({ phone: '254712345678', amount: 950, reference: 'K-2051' });
    expect(calls.map((c) => c.url.split('.co.ke')[1])).toEqual([
      '/oauth/v1/generate?grant_type=client_credentials',
      '/mpesa/stkpush/v1/processrequest',
      '/mpesa/stkpush/v1/processrequest',
    ]);
    expect(calls[1]!.body).toMatchObject({
      Timestamp: '20261222120000',
      Amount: 950,
      PartyA: '254712345678',
    });
    expect(Buffer.from(String(calls[1]!.body.Password), 'base64').toString()).toBe(
      '174379pass20261222120000',
    );
  });

  it.each([
    [{ body: { ResponseCode: '0', ResultCode: '0', CheckoutRequestID: 'ws_1' } }, 'confirmed'],
    [{ body: { ResponseCode: '0', ResultCode: 0, CheckoutRequestID: 'ws_other' } }, 'pending'],
    [{ body: { ResponseCode: '0', ResultCode: '1032', CheckoutRequestID: 'ws_1' } }, 'failed'],
    [{ status: 500, body: { errorCode: '500.001.1001' } }, 'pending'],
    [{ status: 503, body: { ResultCode: '0' } }, 'pending'],
    [{ body: {} }, 'pending'],
  ])('reads %j as %s', async (reply, state) => {
    expect((await client([reply]).daraja.query('ws_1')).state).toBe(state);
  });
});
