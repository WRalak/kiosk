import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type Deps } from '../src/app';
import { acrossCountries, inCountry } from '../src/country';
import { loadEnv } from '../src/env';
import { AdminUser } from '../src/models/admin';
import { Address, Zone } from '../src/models/commerce';
import { ConfigVersion, LedgerEntry } from '../src/models/finance';
import { Account } from '../src/models/identity';
import { Business, CounterSale, Order, Product, Rider } from '../src/models/marketplace';
import { AuditLog } from '../src/models/admin';
import { CountryState, Fault } from '../src/models/ops';
import { Payment, Ticket } from '../src/models/payments';
import { seed } from '../src/seed';
import { configAt } from '../src/services/config';
import { forgetCountries, stillNeeded } from '../src/services/countries';
import {
  Airtel,
  createGateways,
  Mtn,
  Paystack,
  type Checked,
  type Gateway,
  type StartRequest,
} from '../src/services/gateways';
import { trialBalance } from '../src/services/ledger';
import { findProblems } from '../src/services/monitor';
import { PushRefused } from '../src/services/mpesa';
import { sweepPayments } from '../src/services/payments';
import { baseEnv, createAdmin, productionEnv, signIn, testDeps, type Client, type TestDeps } from './helpers';

const SECRET = 'callback-secret-callback-secret-1234';
const AMINA = '0712345678';
const OWNER = '0722000002';
const RIDER = '0798551220';

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
const use = (over: Partial<Deps> = {}) => {
  deps = { ...testDeps({ MPESA_CALLBACK_SECRET: SECRET }), ...over } as TestDeps;
  app = createApp(deps);
};
beforeEach(() => {
  forgetCountries();
  use();
});

/** Uganda with one shop, opened behind the console's back so the rest can be tried. */
async function openUganda() {
  await CountryState.create({ _id: 'UG', open: true });
  forgetCountries();
  return inCountry('UG', async () => {
    const at = [32.62, 0.35];
    await Zone.create({
      estate: 'Ntinda',
      city: 'Kampala',
      region: 'Central',
      centre: at,
      deliveryFee: 3000,
      polygon: {
        type: 'Polygon',
        coordinates: [
          [
            [32.6, 0.3],
            [32.7, 0.3],
            [32.7, 0.4],
            [32.6, 0.4],
            [32.6, 0.3],
          ],
        ],
      },
    });
    await ConfigVersion.create({
      key: 'checkout',
      value: { methods: ['airtel', 'mtn'] },
      effectiveFrom: new Date(0),
      by: 'test',
    });
    const business = await Business.create({
      name: 'Nakato Shop',
      category: 'groceries',
      estate: 'Ntinda',
      landmark: 'Near the stage',
      location: { type: 'Point', coordinates: at },
      opensAt: '00:00',
      closesAt: '23:59',
      open: true,
      deliveryModes: ['kiosk_rider', 'pickup'],
      till: '0772000001',
      kraPin: '1000000001',
      status: 'active',
    });
    const product = await Product.create({
      businessId: business._id,
      name: 'Matooke',
      section: 'Food',
      price: 15_000,
      stock: 50,
    });
    return { business, product };
  });
}
const signInUganda = async (phone = '+256772123456') => {
  const abroad = { 'X-Country': 'UG' };
  await request(app).post('/v1/auth/otp').set(abroad).send({ phone }).expect(200);
  const res = await request(app)
    .post('/v1/auth/verify')
    .set(abroad)
    .send({ phone, code: '246810' })
    .expect(200);
  return (method: 'get' | 'post' | 'patch', path: string, body?: object) => {
    // The header still says Kenya: the account's own country must win.
    const req = request(app)[method](path).set('Authorization', `Bearer ${res.body.token}`);
    return body ? req.send(body) : req;
  };
};

describe('countries', () => {
  it('tells the apps where they are, and opens only Kenya', async () => {
    const { body } = await request(app).get('/v1/market').expect(200);
    expect(body).toMatchObject({ country: 'KE', open: ['KE'], paymentMethods: ['mpesa', 'cash'] });
    expect(body.zones).toHaveLength(8);
    expect(body.languages).toEqual(['en', 'sw']);
    const shut = await request(app).get('/v1/market').set('X-Country', 'UG').expect(403);
    expect(shut.body.error).toMatchObject({
      code: 'COUNTRY_CLOSED',
      message: 'KIOSK isn’t open in Uganda yet.',
    });
    await request(app).get('/v1/market').set('X-Country', 'FR').expect(400);
    await request(app).post('/v1/auth/otp').send({ phone: '+256772123456' }).expect(400);
  });

  it('keeps each country’s shops, orders and money to itself', async () => {
    await seed(deps.vault);
    const { business } = await openUganda();
    const names = async (country: string) =>
      (
        await request(app).get('/v1/catalog/businesses').set('X-Country', country).expect(200)
      ).body.businesses.map((b: { name: string }) => b.name);
    expect(await names('UG')).toEqual(['Nakato Shop']);
    expect(await names('KE')).not.toContain('Nakato Shop');
    await request(app).get(`/v1/catalog/businesses/${business.id}`).expect(404);
    expect(await Business.findById(business.id)).toBeNull();
    expect(await acrossCountries(() => Business.findById(business.id).exec())).not.toBeNull();
    // Records from before there were countries are Kenya's.
    await Order.collection.insertOne({ number: 'K-old' });
    expect(await Order.exists({ number: 'K-old' })).toBeTruthy();
    expect(await inCountry('UG', async () => Order.exists({ number: 'K-old' }))).toBeNull();
  });

  it('opens a country only when everything is signed, priced and able to take money', async () => {
    const admin = await (await createAdmin(deps, 'super_admin')).signIn(app);
    const abroad = { 'X-Country': 'UG' };
    const refused = await admin.post('/v1/admin/countries/open', { open: true }).set(abroad).expect(409);
    for (const words of ['Sign the legal check', 'Set these in UGX', 'way to pay by phone', 'delivery zone'])
      expect(refused.body.error.message).toContain(words);
    await admin.post('/v1/admin/countries/check', { check: 'legal', note: 'ok' }).set(abroad).expect(400);
    for (const check of ['payments', 'legal', 'tax', 'operations', 'languages'])
      await admin
        .post('/v1/admin/countries/check', { check, note: 'Seen by our lawyer, filed under UG/2027' })
        .set(abroad)
        .expect(200);
    await admin
      .post('/v1/admin/zones', {
        estate: 'Ntinda',
        city: 'Kampala',
        region: 'Central',
        lng: 32.62,
        lat: 0.35,
      })
      .set(abroad)
      .expect(201);
    const still = await admin.post('/v1/admin/countries/open', { open: true }).set(abroad).expect(409);
    expect(still.body.error.message).not.toContain('Sign the');
    expect(still.body.error.message).toContain('Set these in UGX');
    // A way to pay that is switched on but has no provider keeps it shut too.
    const providers = () => inCountry('UG', () => stillNeeded(deps));
    await inCountry('UG', async () =>
      ConfigVersion.create({
        key: 'checkout',
        value: { ...(await configAt('checkout')), methods: ['airtel'] },
        effectiveFrom: new Date(0),
        by: 'test',
      }),
    );
    expect((await providers()).join()).toContain('payment provider for: airtel');
    await request(app).get('/v1/market').set(abroad).expect(403);
    await admin.post('/v1/admin/countries/open', { open: false }).expect(409);
    // Kenya got no Kampala zone from this, and every signature is on record.
    expect(await Zone.exists({ estate: 'Ntinda' })).toBeNull();
    expect(await inCountry('UG', async () => AuditLog.countDocuments({ action: /^Signed/ }))).toBe(5);
  });

  it('lets staff work only in the countries they were given', async () => {
    const { user, signIn: enter } = await createAdmin(deps, 'operations');
    const staff = await enter(app);
    await staff.get('/v1/admin/zones').expect(200);
    const { body: me } = await staff.get('/v1/admin/me').expect(200);
    expect(me).toMatchObject({ country: 'KE', countries: ['KE'] });
    expect(me.zones.length).toBeGreaterThan(5);
    await staff.get('/v1/admin/zones').set('X-Country', 'UG').expect(403);
    await staff.get('/v1/admin/countries').expect(403);
    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    await boss.put(`/v1/admin/staff/${user.id}/countries`, { countries: ['UG'] }).expect(200);
    expect((await AdminUser.findById(user.id))!.countries).toEqual(['UG']);
    await staff.get('/v1/admin/zones').expect(401);
  });
});

describe('paying in another country', () => {
  const answers = new Map<string, Checked>();
  const airtel = {
    start: vi.fn(async (_r: StartRequest) => ({ checkoutRequestId: randomUUID() })),
    check: vi.fn(async (id: string): Promise<Checked> => answers.get(id) ?? { state: 'pending' }),
  } satisfies Gateway;

  it('confirms only the right amount in the right money, and books it there', async () => {
    use({ gateways: { 'airtel:UG': airtel } });
    await seed(deps.vault);
    const { business, product } = await openUganda();
    const nakato = await signInUganda();
    await nakato('patch', '/v1/me', { name: 'Nakato Grace' }).expect(200);
    const address = await nakato('post', '/v1/customer/addresses', {
      label: 'Home',
      estate: 'Ntinda',
      landmark: 'Behind the petrol station',
    }).expect(201);
    expect(address.body).toMatchObject({ city: 'Kampala', building: '' });
    const order = {
      clientKey: randomUUID(),
      businessId: business.id,
      items: [{ productId: product.id, qty: 1 }],
      fulfilment: 'delivery',
      addressId: address.body.id,
      paymentMethod: 'airtel',
    };
    // Kenya's M-Pesa isn't a way to pay in Uganda.
    const wrong = await nakato('post', '/v1/customer/orders', { ...order, paymentMethod: 'mpesa' }).expect(
      409,
    );
    expect(wrong.body.error.code).toBe('METHOD_OFF');
    const placed = await nakato('post', '/v1/customer/orders', order).expect(201);
    await nakato('post', '/v1/payments/start', { orderId: placed.body.id }).expect(200);
    const total = placed.body.total as number;
    expect(airtel.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: 'airtel', phone: '256772123456', amount: total, currency: 'UGX' }),
    );
    const payment = await inCountry('UG', async () => Payment.findOne().orFail());
    expect(payment).toMatchObject({ provider: 'airtel', currency: 'UGX', simulated: false });

    const hook = (secret = SECRET) =>
      request(app)
        .post(`/v1/payments/hooks/airtel/UG/${secret}`)
        .send({ transaction: { id: payment.checkoutRequestId, status_code: 'TS' } });
    const paid = async () =>
      (await nakato('get', `/v1/payments/${placed.body.id}/status`)).body.paymentStatus;
    const wait = () => vi.waitFor(async () => expect(airtel.check).toHaveBeenCalled());

    // Saying it is paid changes nothing while Airtel says it isn't.
    await hook('wrong-secret').expect(404);
    await hook().expect(200);
    await wait();
    expect(await paid()).toBe('processing');

    // Another currency, and too little: neither pays for the order, and staff hear about it.
    for (const odd of [
      { currency: 'KES', amount: total },
      { currency: 'UGX', amount: 500 },
    ]) {
      answers.set(payment.checkoutRequestId!, { state: 'confirmed', receipt: 'AIR1', ...odd });
      airtel.check.mockClear();
      await hook().expect(200);
      await wait();
      expect(await paid()).toBe('processing');
    }
    await vi.waitFor(async () => expect(await Fault.countDocuments({ kind: 'money' })).toBeGreaterThan(0));

    answers.set(payment.checkoutRequestId!, {
      state: 'confirmed',
      receipt: 'AIR1',
      currency: 'UGX',
      amount: total,
    });
    await hook().expect(200);
    await vi.waitFor(async () => expect(await paid()).toBe('paid'));
    await hook().expect(200);

    const entries = await inCountry('UG', async () => LedgerEntry.find({ type: 'customer_payment' }));
    expect(entries.map((e) => [e.debit, e.amount, e.currency])).toEqual([['airtel', total, 'UGX']]);
    expect(await LedgerEntry.countDocuments({ currency: 'UGX' })).toBe(0);
    expect(await inCountry('UG', () => trialBalance())).toMatchObject({ balanced: true });
    // A Kenyan account can't see it, whoever it says it is.
    const amina = await signIn(app, AMINA);
    await amina.call('get', `/v1/customer/orders/${placed.body.id}`).expect(404);
    expect((await acrossCountries(() => Account.findOne({ phone: '256772123456' }).exec()))!.country).toBe(
      'UG',
    );
  });
});

describe('a payment company that never answers', () => {
  const answers = new Map<string, Checked>();
  let n = 0;
  const airtel = {
    newId: () => `air-${++n}`,
    start: vi.fn(async (_r: StartRequest): Promise<{ checkoutRequestId: string }> => {
      throw new Error('timed out');
    }),
    check: vi.fn(async (id: string): Promise<Checked> => answers.get(id) ?? { state: 'pending' }),
  } satisfies Gateway;
  let id: string;
  let amina: Client;
  beforeEach(async () => {
    use({ gateways: { 'airtel:KE': airtel } });
    await seed(deps.vault);
    await Business.updateMany({}, { opensAt: '00:00', closesAt: '23:59' });
    await ConfigVersion.create({
      key: 'checkout',
      value: { methods: ['mpesa', 'airtel'] },
      effectiveFrom: new Date(0),
      by: 'test',
    });
    amina = await signIn(app, AMINA);
    const shop = await Business.findOne({ name: /Swahili/ }).orFail();
    const placed = await amina
      .call('post', '/v1/customer/orders', {
        clientKey: randomUUID(),
        businessId: shop.id,
        items: [{ productId: (await Product.findOne({ name: 'Beef Biryani' }).orFail()).id, qty: 1 }],
        fulfilment: 'delivery',
        addressId: (await Address.findOne().orFail()).id,
        paymentMethod: 'airtel',
      })
      .expect(201);
    id = placed.body.id as string;
  });
  const start = () => amina.call('post', '/v1/payments/start', { orderId: id });

  it('still has its payment written down, so the money is found when it arrives', async () => {
    await start().expect(502);
    const payment = await Payment.findOne({ orderId: id }).orFail();
    expect(payment).toMatchObject({ status: 'pending', provider: 'airtel' });
    expect(airtel.start).toHaveBeenLastCalledWith(expect.objectContaining({ id: payment.checkoutRequestId }));
    // The first prompt may still be on the phone, so a second isn't sent.
    expect((await start().expect(409)).body.error.code).toBe('PROMPT_SENT');
    answers.set(payment.checkoutRequestId, { state: 'confirmed', receipt: 'AIRTEL12345' });
    await sweepPayments(deps);
    await Payment.collection.updateOne(
      { _id: payment._id },
      { $set: { createdAt: new Date(Date.now() - 180_000) } },
    );
    await sweepPayments(deps);
    expect((await Order.findById(id).orFail()).paymentStatus).toBe('paid');
    expect(await LedgerEntry.countDocuments({ debit: 'airtel', type: 'customer_payment' })).toBe(1);
  });

  it('lets the customer try again at once after a clear no', async () => {
    airtel.start.mockRejectedValueOnce(new PushRefused('no'));
    await start().expect(502);
    expect(await Payment.findOne({ orderId: id }).orFail()).toMatchObject({ status: 'failed' });
    expect((await Order.findById(id).orFail()).paymentStatus).toBe('failed');
    airtel.start.mockResolvedValueOnce({ checkoutRequestId: 'unused' });
    await start().expect(200);
    expect(await Payment.countDocuments({ orderId: id, status: 'pending' })).toBe(1);
  });
});

describe('payment companies', () => {
  /** Answers each request in turn, and keeps what was asked. */
  const server = (...replies: [number, unknown][]) => {
    const asked: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
    const http = (async (url: string, init: RequestInit = {}) => {
      asked.push({
        url,
        method: init.method ?? 'GET',
        headers: init.headers as Record<string, string>,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const [status, body] = replies.shift()!;
      return new Response(status === 202 ? null : JSON.stringify(body), { status });
    }) as typeof fetch;
    return { asked, http };
  };
  const token: [number, unknown] = [200, { access_token: 't1', expires_in: '3600' }];
  const ask: StartRequest = {
    method: 'airtel',
    phone: '256772123456',
    email: 'k-1@orders.kiosk.invalid',
    amount: 18_000,
    currency: 'UGX',
    reference: 'K-2051',
  };

  it('Airtel: asks on the phone, and believes only its own answer', async () => {
    const { asked, http } = server(
      token,
      [200, { status: { success: true } }],
      [200, { data: { transaction: { id: 'x', status: 'TIP' } }, status: {} }],
    );
    const airtel = new Airtel({ live: false, id: 'i', secret: 's', country: 'UG' }, http);
    const { checkoutRequestId: id } = await airtel.start(ask);
    expect(asked[1]).toMatchObject({
      url: 'https://openapiuat.airtel.africa/merchant/v1/payments/',
      headers: { Authorization: 'Bearer t1', 'X-Country': 'UG', 'X-Currency': 'UGX' },
      body: { subscriber: { msisdn: '772123456' }, transaction: { amount: 18_000, id } },
    });
    expect(await airtel.check(id)).toEqual({ state: 'pending' });
    // The key is used again, not asked for each time.
    expect(asked.filter((a) => a.url.endsWith('/token'))).toHaveLength(1);

    const answer = async (transaction: object) =>
      new Airtel(
        { live: true, id: 'i', secret: 's', country: 'UG' },
        server(token, [200, { data: { transaction }, status: { response_code: 'DP00800001007' } }]).http,
      ).check('abc');
    expect(await answer({ id: 'abc', status: 'TS', airtel_money_id: 'AM1' })).toEqual({
      state: 'confirmed',
      receipt: 'AM1',
    });
    expect(await answer({ id: 'another', status: 'TS', airtel_money_id: 'AM1' })).toEqual({
      state: 'pending',
    });
    expect(await answer({ id: 'abc', status: 'TF' })).toMatchObject({ state: 'failed' });

    const no = server(token, [400, { status: { response_code: 'DP1' } }]);
    await expect(
      new Airtel({ live: false, id: 'i', secret: 's', country: 'UG' }, no.http).start(ask),
    ).rejects.toThrow(PushRefused);
  });

  it('MTN: asks on the phone, and reads back the amount', async () => {
    const { asked, http } = server(
      token,
      [202, null],
      [
        200,
        {
          status: 'SUCCESSFUL',
          amount: '18000',
          currency: 'UGX',
          financialTransactionId: '987',
        },
      ],
    );
    const mtn = new Mtn({ live: true, key: 'k', user: 'u', secret: 's', country: 'UG' }, http);
    const { checkoutRequestId: id } = await mtn.start({ ...ask, method: 'mtn' });
    expect(asked[1]).toMatchObject({
      url: 'https://proxy.momoapi.mtn.com/collection/v1_0/requesttopay',
      headers: {
        'X-Reference-Id': id,
        'X-Target-Environment': 'mtnuganda',
        'Ocp-Apim-Subscription-Key': 'k',
      },
      body: { amount: '18000', currency: 'UGX', payer: { partyId: '256772123456' } },
    });
    expect(await mtn.check(id)).toEqual({
      state: 'confirmed',
      receipt: '987',
      amount: 18_000,
      currency: 'UGX',
    });
  });

  it('Paystack: sends people to its page, counts in hundredths, and signs its messages', async () => {
    const { asked, http } = server(
      [
        200,
        {
          status: true,
          data: { reference: 'K2051-r', authorization_url: 'https://checkout.paystack.com/abc' },
        },
      ],
      [200, { data: { reference: 'K2051-r', status: 'success', amount: 72_500, currency: 'KES', id: 44 } }],
      [200, { data: { reference: 'K2051-r', status: 'abandoned' } }],
    );
    const paystack = new Paystack({ secret: 'sk_test_x', country: 'KE' }, http);
    expect(
      await paystack.start({ ...ask, id: 'K2051-r', method: 'card', amount: 725, currency: 'KES' }),
    ).toEqual({
      checkoutRequestId: 'K2051-r',
      checkoutUrl: 'https://checkout.paystack.com/abc',
    });
    expect(asked[0]!.body).toMatchObject({
      amount: 72_500,
      currency: 'KES',
      channels: ['card'],
      reference: 'K2051-r',
    });
    expect(await paystack.check('K2051-r')).toEqual({
      state: 'confirmed',
      receipt: '44',
      amount: 725,
      currency: 'KES',
    });
    expect(await paystack.check('K2051-r')).toEqual({ state: 'pending' });

    use({ gateways: { 'paystack:KE': paystack } });
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'unknown' } });
    const sign = (key: string) => createHmac('sha512', key).update(body).digest('hex');
    const send = (signature: string) =>
      request(app)
        .post(`/v1/payments/hooks/paystack/KE/${SECRET}`)
        .set('Content-Type', 'application/json')
        .set('x-paystack-signature', signature)
        .send(body);
    await send(sign('sk_test_other')).expect(404);
    await send(sign('sk_test_x')).expect(200);
  });

  it('are off until their settings are filled in, and never pretend in production', async () => {
    expect(createGateways(loadEnv(baseEnv))).toEqual({});
    expect(() => loadEnv({ ...baseEnv, AIRTEL_CLIENT_ID: 'x' })).toThrow(/AIRTEL_CLIENT_SECRET/);
    expect(() => loadEnv({ ...baseEnv, PAYSTACK_SECRET_KEY_KE: 'sk_live_x' })).toThrow(/sk_test_/);
    const env = { AIRTEL_CLIENT_ID: 'x', AIRTEL_CLIENT_SECRET: 'x', AIRTEL_COUNTRIES: 'KE, ug' };
    expect(Object.keys(createGateways(loadEnv({ ...baseEnv, ...env })))).toEqual(['airtel:KE', 'airtel:UG']);

    // Staff switch on Airtel in Kenya before it is set up: the app must not offer it.
    await ConfigVersion.create({
      key: 'checkout',
      value: { methods: ['mpesa', 'airtel'] },
      effectiveFrom: new Date(0),
      by: 'test',
    });
    const live = createApp(testDeps({}, productionEnv));
    expect((await request(live).get('/v1/market').expect(200)).body.paymentMethods).toEqual([
      'mpesa',
      'cash',
    ]);
    expect((await request(app).get('/v1/market')).body.paymentMethods).toEqual(['mpesa', 'airtel', 'cash']);
  });
});

describe('addresses without streets', () => {
  it('needs a landmark and a known neighbourhood, nothing else', async () => {
    const amina = await signIn(app, AMINA);
    const post = (body: object) => amina.call('post', '/v1/customer/addresses', { label: 'Home', ...body });
    const { body } = await post({
      estate: 'Bamburi',
      landmark: 'Next to the mosque',
      directions: 'Ask for Mama Njeri at the blue gate',
      phone: '0733 000 111',
    }).expect(201);
    expect(body).toMatchObject({
      city: 'Mombasa',
      region: 'Mombasa',
      phone: '254733000111',
      hasLocation: false,
    });
    await post({ estate: 'Bamburi' }).expect(400);
    await post({ estate: 'Atlantis', landmark: 'Under the sea' }).expect(400);
    await post({ estate: 'Bamburi', landmark: 'Near the stage', city: 'Nairobi' }).expect(400);
  });
});

describe('ordering together', () => {
  it('lets friends choose, and only the host close it', async () => {
    await seed(deps.vault);
    const [amina, juma] = [await signIn(app, AMINA), await signIn(app, '0712000077', 'Juma Said')];
    const business = (await Business.findOne({ name: /Swahili/ }))!;
    const dish = (await Product.findOne({ name: 'Beef Biryani' }))!;
    const other = (await Product.findOne({ businessId: { $ne: business._id } }))!;
    const { body: group } = await amina
      .call('post', '/v1/customer/groups', { businessId: business.id })
      .expect(201);
    const path = `/v1/customer/groups/${group.code}`;
    const choose = (who: Client, items: object[]) => who.call('put', `${path}/items`, { items });
    await choose(amina, [{ productId: dish.id, qty: 1 }]).expect(200);
    await choose(juma, [{ productId: other.id, qty: 1 }]).expect(409);
    const { body } = await choose(juma, [{ productId: dish.id, qty: 2, note: 'No chilli' }]).expect(200);
    expect(body).toMatchObject({ host: false, total: dish.price * 3 });
    // First names only.
    expect(body.people.map((p: { name: string }) => p.name)).toEqual(['Amina', 'Juma']);
    await juma.call('post', `${path}/close`).expect(403);
    await amina.call('post', `${path}/close`).expect(200);
    await choose(juma, [{ productId: dish.id, qty: 9 }]).expect(409);
    await juma.call('delete', path).expect(200);
    await amina.call('get', path).expect(200);
    await amina.call('get', '/v1/customer/groups/AAAAAAAA').expect(404);
  });
});

describe('the shop’s day', () => {
  const open = async () => {
    await seed(deps.vault);
    const owner = await signIn(app, OWNER);
    await owner.call('post', '/v1/me/role', { role: 'business' }).expect(200);
    const { body: shop } = await owner.call('get', '/v1/business/me').expect(200);
    const product = (await Product.findOne({ businessId: shop.id, 'variants.0': { $exists: false } }))!;
    return { owner, shop, product };
  };

  it('counts a counter sale once, takes the stock, and can take it back', async () => {
    const { owner, shop, product } = await open();
    const sell = (extra: object = {}) =>
      owner.call('post', '/v1/business/counter-sales', {
        clientKey: randomUUID(),
        items: [{ productId: product.id, qty: 2 }],
        method: 'cash',
        ...extra,
      });
    const clientKey = randomUUID();
    const mpesa = { clientKey, method: 'mobile_money', reference: 'tlk4h7xq2m' };
    await sell(mpesa).expect(201);
    const { body: again } = await sell(mpesa).expect(201);
    expect(again.counter).toMatchObject({
      sales: 1,
      total: product.price * 2,
      mobileMoney: product.price * 2,
    });
    expect((await Product.findById(product.id))!.stock).toBe(product.stock - 2);
    // One M-Pesa message can't pay for two sales.
    expect((await sell({ ...mpesa, clientKey: randomUUID() }).expect(409)).body.error.code).toBe('CODE_USED');
    // Prices come from the shop's own list.
    await sell({ total: 1 }).expect(400);
    await sell({ items: [{ productId: product.id, qty: 999 }] }).expect(409);

    const { body: day } = await sell({ other: 50 }).expect(201);
    expect(day.counter).toMatchObject({ sales: 2, cash: product.price * 2 + 50 });
    expect(day.cashExpected).toBeGreaterThanOrEqual(product.price * 2 + 50);
    const sale = (await CounterSale.findOne({ businessId: shop.id, method: 'cash' }))!;
    const { body: after } = await owner
      .call('post', `/v1/business/counter-sales/${sale.id}/void`)
      .expect(200);
    expect(after.counter).toMatchObject({ sales: 1, cash: 0 });
    expect(after.sales).toHaveLength(2);
    await owner.call('post', `/v1/business/counter-sales/${sale.id}/void`).expect(409);
    expect((await Product.findById(product.id))!.stock).toBe(product.stock - 2);
    // None of it is KIOSK's money.
    expect(await LedgerEntry.countDocuments({ 'meta.counter': true })).toBe(0);
  });

  it('opens a branch only after KIOSK says yes, with its own orders', async () => {
    const { owner, shop } = await open();
    const asked = await owner
      .call('post', '/v1/business/branches', {
        name: 'Second Shop',
        estate: 'Nyali',
        landmark: 'Opposite the supermarket',
        phone: '0722000002',
      })
      .expect(201);
    const branch = asked.body.branches.find((b: { main: boolean }) => !b.main);
    expect(branch).toMatchObject({ status: 'pending', current: false });
    await owner.call('post', `/v1/business/branches/${branch.id}/open`).expect(409);
    const admin = await (await createAdmin(deps, 'super_admin')).signIn(app);
    await admin
      .post(`/v1/admin/businesses/${branch.id}/status`, { status: 'active', reason: 'Visited the shop' })
      .expect(200);
    await owner.call('post', `/v1/business/branches/${branch.id}/open`).expect(200);
    expect((await owner.call('get', '/v1/business/me')).body.id).toBe(branch.id);
    expect((await owner.call('get', '/v1/business/products')).body.products).toEqual([]);
    // Somebody else's shop is not a branch.
    const other = (await Business.findOne({ _id: { $nin: [shop.id, branch.id] } }))!;
    await owner.call('post', `/v1/business/branches/${other.id}/open`).expect(404);
  });
});

describe('a rider who needs help', () => {
  it('reaches KIOSK and the person they chose', async () => {
    await seed(deps.vault);
    const kevin = await signIn(app, RIDER);
    await kevin.call('post', '/v1/me/role', { role: 'rider' }).expect(200);
    const bare = await kevin.call('post', '/v1/rider/sos', { what: 'breakdown' }).expect(201);
    expect(bare.body.contactTold).toBe(false);
    const contact = { name: 'Grace', phone: '0733000222' };
    const { body: me } = await kevin.call('put', '/v1/rider/emergency-contact', contact).expect(200);
    expect(me.emergency).toEqual({ name: 'Grace', phone: '254733000222' });
    const { body } = await kevin
      .call('post', '/v1/rider/sos', { what: 'accident', location: { lng: 39.7, lat: -4 } })
      .expect(201);
    expect(body.contactTold).toBe(true);
    expect(deps.sent.at(-1)).toMatchObject({ phone: '254733000222' });
    expect(deps.sent.at(-1)!.message).toContain('q=-4,39.7');
    expect(await Ticket.countDocuments({ kind: 'safety', status: 'open' })).toBe(2);
    expect(await findProblems()).toContainEqual(expect.objectContaining({ key: 'sos', level: 'critical' }));
    // Nobody else sees who their contact is.
    expect(await Rider.countDocuments({ 'emergency.phone': '254733000222' })).toBe(1);
    expect(await Address.countDocuments({ phone: '254733000222' })).toBe(0);
  });
});
