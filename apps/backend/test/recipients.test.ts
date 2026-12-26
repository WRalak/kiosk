import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { DocOf } from '../src/database/model';
import { acrossCountries } from '../src/country';
import { AuditLog } from '../src/models/admin';
import { Address } from '../src/models/commerce';
import { Job } from '../src/models/delivery';
import { ConfigVersion } from '../src/models/finance';
import { Account, OtpCode } from '../src/models/identity';
import { Business, Order, Product } from '../src/models/marketplace';
import { Refund } from '../src/models/payments';
import { OrderChange, Recipient, RecipientNotice, RiskEvent } from '../src/models/recipients';
import { seed } from '../src/seed';
import { configAt } from '../src/services/config';
import { dataOf } from '../src/services/privacy';
import { purgeDeletedAccounts } from '../src/services/purge';
import { linkTokenOf } from '../src/services/recipients';
import { createAdmin, sendProof, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client, hassan: Client, kevin: Client;
let shop: DocOf<typeof Business>;
let samosa: { productId: string; qty: number };

/** Never the buyer's number, and it has no KIOSK account. */
const JUMA = '0733111222';
const JUMA_FULL = '254733111222';
const BUYER = '254712345678';
const juma = {
  name: 'Juma Otieno',
  phone: JUMA,
  altPhone: '0733111333',
  estate: 'Nyali',
  landmark: 'Behind the Nyali post office',
  street: 'Links Road',
  building: 'Sea Breeze',
  house: 'C7',
  directions: 'Ring twice at the green gate',
};

beforeEach(async () => {
  deps = testDeps({ SITE_URL: 'https://kiosk.example' });
  app = createApp(deps);
  await seed(deps.vault);
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  samosa = { productId: (await Product.findOne({ name: 'Beef Samosa ×3' }).orFail()).id, qty: 4 };
  [amina, hassan, kevin] = await Promise.all([
    signIn(app, '0712345678'),
    signIn(app, '0722000002'),
    signIn(app, '0798551220'),
  ]);
  deps.sent.length = 0;
});

const add = async (extra: object = {}): Promise<string> =>
  (await amina.call('post', '/v1/customer/recipients', { ...juma, ...extra }).expect(201)).body.id;
const send = (recipientId: string, extra: object = {}) =>
  amina.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items: [samosa],
    fulfilment: 'delivery',
    recipientId,
    paymentMethod: 'mpesa',
    ...extra,
  });
type Placed = { id: string; number: string; deliveryPin: string; total: number; deliveryFee: number };
/** Placed for Juma and paid, the way the app does it. */
const sendPaid = async (extra: object = {}, person: object = {}): Promise<Placed> => {
  const res = await send(await add(person), extra);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await pay(res.body.id);
  return res.body;
};
const pay = async (id: string) => {
  await amina.call('post', '/v1/payments/start', { orderId: id }).expect(200);
  await amina.call('post', `/v1/payments/${id}/simulate`, { outcome: 'paid' }).expect(200);
  await settled();
};
const move = (id: string, body: object) => hassan.call('post', `/v1/business/orders/${id}/status`, body);
const pack = async (id: string, deliveryMode = 'kiosk_rider') => {
  await move(id, { status: 'accepted' }).expect(200);
  await move(id, { status: 'preparing' }).expect(200);
  await move(id, { status: 'ready', deliveryMode }).expect(200);
};
const ride = async (id: string) => {
  await pack(id);
  await kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
  const { offers } = (await kevin.call('get', '/v1/rider/jobs').expect(200)).body;
  const job = (await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/accept`).expect(200)).body;
  await kevin.call('post', `/v1/rider/jobs/${job.id}/pickup`).expect(200);
  await settled();
  return { offer: offers[0], job };
};
const codeOf = async (res: PromiseLike<{ body: { error?: { code: string } } }>) =>
  (await res).body.error?.code;
const textsTo = (phone: string) => deps.sent.filter((s) => s.phone === phone).map((s) => s.message);
const tokenIn = (text: string) => /\/r#([\w-]{24})/.exec(text)![1]!;
const open = (token: string) => request(app).post('/v1/recipient/order').send({ token });
const say = (token: string, what: string) => request(app).post('/v1/recipient/report').send({ token, what });
const rules = async (value: object) =>
  ConfigVersion.create({
    key: 'recipients',
    value: { ...(await configAt('recipients')), ...value },
    effectiveFrom: new Date(),
    by: 'test',
  });
const askCode = async () => {
  await OtpCode.deleteMany({ phone: BUYER });
  await amina.call('post', '/v1/customer/confirm-code').expect(200);
};
const change = (id: string, body: object = {}) =>
  amina.call('put', `/v1/customer/orders/${id}/recipient`, { ...juma, ...body });
const details = async (id: string) => (await amina.call('get', `/v1/customer/orders/${id}`).expect(200)).body;

describe('people a customer orders for', () => {
  it('are saved with their place, changed and removed, and seen by nobody else', async () => {
    const id = await add();
    const { recipients, on, cash } = (await amina.call('get', '/v1/customer/recipients').expect(200)).body;
    expect([on, cash]).toEqual([true, false]);
    expect(recipients).toMatchObject([
      { id, name: 'Juma Otieno', phone: JUMA_FULL, estate: 'Nyali', city: 'Mombasa' },
    ]);
    expect((await hassan.call('post', '/v1/me/role', { role: 'customer' })).status).toBe(200);
    expect((await hassan.call('get', '/v1/customer/recipients').expect(200)).body.recipients).toEqual([]);
    await hassan.call('put', `/v1/customer/recipients/${id}`, juma).expect(404);
    await hassan.call('delete', `/v1/customer/recipients/${id}`).expect(200);
    expect(await Recipient.count({ id })).toBe(1);
    const changed = await amina.call('put', `/v1/customer/recipients/${id}`, {
      ...juma,
      altPhone: '',
      house: 'D1',
    });
    expect(changed.body).toMatchObject({ altPhone: null, house: 'D1' });
    await amina.call('delete', `/v1/customer/recipients/${id}`).expect(200);
    expect(await Recipient.count({ id })).toBe(0);
  });

  it('need a real number that isn’t the buyer’s, and a place KIOSK serves', async () => {
    const tryIt = (extra: object) => amina.call('post', '/v1/customer/recipients', { ...juma, ...extra });
    for (const phone of ['0700000000', '0711111111', '12345', '0201234567', ''])
      await tryIt({ phone }).expect(400);
    expect(await codeOf(tryIt({ phone: '0712 345 678' }))).toBe('THATS_YOU');
    expect(await codeOf(tryIt({ estate: 'Atlantis' }))).toBe('NO_ZONE');
    await tryIt({ name: 'Win at www.prize.com' }).expect(400);
  });

  it('stay only for one order when the buyer says so', async () => {
    const id = await add({ keep: false });
    await send(id).expect(201);
    expect(await Recipient.count({ id })).toBe(0);
    expect((await Order.findOne({ 'recipient.phone': JUMA_FULL }).orFail()).address?.house).toBe('C7');
  });
});

describe('the price and the place', () => {
  const quote = async (body: object) =>
    (
      await amina.call('post', '/v1/customer/orders/quote', {
        businessId: shop.id,
        items: [samosa],
        fulfilment: 'delivery',
        ...body,
      })
    ).body;

  it('follow the recipient, in the buyer’s neighbourhood or another', async () => {
    const mine = await Address.findOne().orFail();
    const same = await add({
      estate: mine.estate,
      location: { lng: mine.location!.coordinates[0], lat: mine.location!.coordinates[1] },
    });
    const far = await add({ estate: 'Likoni', phone: '0733111444' });
    const [toMe, toSame, toFar] = [
      await quote({ addressId: mine.id }),
      await quote({ recipientId: same }),
      await quote({ recipientId: far, addressId: mine.id }),
    ];
    expect(toSame).toMatchObject({
      deliveryFee: toMe.deliveryFee,
      distanceKm: toMe.distanceKm,
      total: toMe.total,
    });
    expect(toFar.distanceKm).toBeGreaterThan(toMe.distanceKm);
    expect(toFar.deliveryFee).toBeGreaterThan(toMe.deliveryFee);
    for (const q of [toMe, toFar])
      expect(q.total).toBe(q.subtotal + q.deliveryFee + q.serviceFee - q.discount - q.credit);
  });

  it('are refused outside the delivery area, before anything is paid', async () => {
    const id = await add();
    await Business.updateOne({ id: shop.id }, { $set: { areas: ['Bamburi'] } });
    expect((await quote({ recipientId: id })).error.code).toBe('OUT_OF_AREA');
    expect(await codeOf(send(id))).toBe('OUT_OF_AREA');
    expect(await Order.count({ customerId: amina.me.id, 'recipient.version': { $exists: true } })).toBe(0);
    // The app lists shops for the recipient's place in the same way.
    const { businesses } = (await request(app).get('/v1/catalog/businesses?to=Nyali').expect(200)).body;
    expect(businesses.map((b: { id: string }) => b.id)).not.toContain(shop.id);
  });

  it('never use somebody else’s saved person', async () => {
    const other = await signIn(app, '0744000001', 'Zed');
    const { body } = await other.call('post', '/v1/customer/recipients', juma).expect(201);
    expect(await codeOf(send(body.id))).toBe('NOT_FOUND');
  });
});

describe('paying', () => {
  it('is the buyer’s part: no cash at the door unless staff allow it, and never for a gift', async () => {
    const id = await add();
    const cash = { paymentMethod: 'cash' };
    expect(await codeOf(send(id, cash))).toBe('NO_CASH');
    await rules({ cash: true });
    expect(await codeOf(send(id, { ...cash, gift: true }))).toBe('NO_CASH');
    // Whoever is asked for money is told who sent it, whatever the buyer chose.
    const placed = (await send(id, { ...cash, showSender: false }).expect(201)).body;
    await settled();
    const [text] = textsTo(JUMA_FULL);
    expect(text).toContain('Amina');
    expect(text).toContain('in cash');
    expect((await open(tokenIn(text!)).expect(200)).body).toMatchObject({ cashToPay: placed.total });
  });

  it('can’t be moved to whoever receives it once the order is placed', async () => {
    const id = await add();
    const gift = (await send(id, { gift: true }).expect(201)).body;
    const plain = (await send(id, { showSender: false }).expect(201)).body;
    const switching = (order: { id: string }) => amina.call('post', `/v1/payments/${order.id}/cash`);
    const offered = async (order: { id: string }) =>
      (await amina.call('get', `/v1/payments/${order.id}/status`).expect(200)).body.cashAllowed;
    expect([await codeOf(switching(gift)), await codeOf(switching(plain))]).toEqual(['NO_CASH', 'NO_CASH']);
    expect([await offered(gift), await offered(plain)]).toEqual([false, false]);
    await rules({ cash: true });
    expect([await offered(gift), await offered(plain)]).toEqual([false, true]);
    expect(await codeOf(switching(gift))).toBe('NO_CASH');
    await switching(plain).expect(200);
    await settled();
    expect(textsTo(JUMA_FULL)[0]).toContain('Amina');
  });

  it('comes first: the recipient and the shop hear nothing until KIOSK has confirmed the money', async () => {
    const order = (await send(await add()).expect(201)).body;
    await settled();
    expect(textsTo(JUMA_FULL)).toEqual([]);
    await hassan.call('get', `/v1/business/orders/${order.id}`).expect(404);
    // A total or a status sent by the app is worth nothing.
    await send(await add({ phone: '0733111555' }), { paymentStatus: 'paid', total: 1 });
    expect(await Order.count({ 'recipient.version': { $exists: true }, paymentStatus: 'paid' })).toBe(0);
    await pay(order.id);
    expect(textsTo(JUMA_FULL)).toHaveLength(1);
    await hassan.call('get', `/v1/business/orders/${order.id}`).expect(200);
  });
});

describe('a delivery to someone without an account', () => {
  it('goes from the buyer’s phone to the recipient’s hands', async () => {
    const order = await sendPaid({ message: 'Get well soon' });
    expect(await Account.exists({ phone: JUMA_FULL })).toBe(false);
    const [hello] = textsTo(JUMA_FULL);
    expect(hello).toMatch(/Amina.* sent you an order from Swahili/);
    expect(hello).toContain('nothing to pay');
    const token = tokenIn(hello!);

    const { offer, job } = await ride(order.id);
    // Before taking it a rider sees only roughly where. After, everything needed at the recipient's door.
    expect(offer.drops[0]).toMatchObject({ phone: null, house: '', estate: 'Nyali' });
    expect(job.drops[0]).toMatchObject({
      customer: 'Juma Otieno',
      phone: JUMA_FULL,
      altPhone: '254733111333',
      house: 'C7',
      directions: 'Ring twice at the green gate',
      forOther: true,
      gift: false,
      collectCash: 0,
    });
    expect((await Job.findById(job.id).orFail()).drops[0]!.estate).toBe('Nyali');

    const texts = textsTo(JUMA_FULL);
    expect(texts[1]).toContain(`Your PIN is ${order.deliveryPin}`);
    const page = (await open(token).expect(200)).body;
    expect(page).toMatchObject({
      status: 'on_the_way',
      pin: order.deliveryPin,
      message: 'Get well soon',
      estate: 'Nyali',
      cashToPay: null,
      rider: { phone: '254798551220' },
    });

    const mine = await details(order.id);
    expect(mine).toMatchObject({
      recipientName: 'Juma Otieno',
      recipient: { name: 'Juma Otieno', canChange: false, link: `https://kiosk.example/r#${token}` },
      rider: { phone: '254798551220' },
    });
    expect(mine.recipient.notices.map((n: { kind: string; sent: boolean }) => [n.kind, n.sent])).toEqual([
      ['sent_to_you', true],
      ['on_the_way', true],
    ]);
    const wrong = String((Number(order.deliveryPin) + 1) % 10_000).padStart(4, '0');
    const confirm = (pin: string) => kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin });
    expect(await codeOf(confirm(wrong))).toBe('WRONG_PIN');
    await confirm(order.deliveryPin).expect(200);
    await settled();
    expect(textsTo(JUMA_FULL).at(-1)).toContain('handed over');
    expect(textsTo(BUYER).at(-1)).toContain('Juma has order');
    expect((await open(token).expect(200)).body).toMatchObject({
      status: 'delivered',
      pin: null,
      rider: null,
    });
    // The buyer paid once, through the same ledger as any order.
    expect(await Order.findById(order.id).orFail()).toMatchObject({
      customerId: amina.me.id,
      paymentStatus: 'paid',
    });
  });

  it('never shows the buyer’s details to the recipient or the rider, nor the PIN to the rider or the shop', async () => {
    const order = await sendPaid({ showSender: false });
    const { offer, job } = await ride(order.id);
    const token = tokenIn(textsTo(JUMA_FULL)[0]!);
    const page = await open(token).expect(200);
    const forRider = [
      JSON.stringify(offer),
      JSON.stringify(job),
      (await kevin.call('get', `/v1/rider/jobs/${job.id}`).expect(200)).text,
      (await kevin.call('get', '/v1/rider/history').expect(200)).text,
    ];
    const buyer = (await Account.findById(amina.me.id).orFail()).name;
    for (const text of [page.text, ...textsTo(JUMA_FULL), ...forRider]) {
      expect(text).not.toContain(BUYER);
      expect(text).not.toContain(buyer);
      expect(text).not.toMatch(/receipt|mpesa/i);
    }
    expect(page.body.from).toBeNull();
    expect(page.text).not.toContain(String(order.total));
    expect(page.text).not.toMatch(/unitPrice|subtotal|total"/);
    const forShop = (await hassan.call('get', `/v1/business/orders/${order.id}`).expect(200)).text;
    for (const text of [...forRider, forShop]) {
      expect(text.toLowerCase()).not.toContain('pin"');
      expect(text).not.toContain(token);
    }
    // Following it live is still only for its buyer, its shop and its rider.
    const stranger = await signIn(app, JUMA, 'Juma');
    await stranger.call('get', `/v1/customer/orders/${order.id}`).expect(404);
    await stranger.call('get', `/v1/tracking/${order.id}`).expect(404);
  });

  it('opens only with the right link, which ends a week after the order', async () => {
    const order = await sendPaid();
    const token = tokenIn(textsTo(JUMA_FULL)[0]!);
    await open('x'.repeat(24)).expect(404);
    await open(order.id).expect(404);
    await open('short').expect(400);
    expect(JSON.stringify(await Order.findById(order.id))).not.toContain(token);
    await move(order.id, { status: 'rejected', reason: 'Sold out' }).expect(200);
    await settled();
    await open(token).expect(200);
    const o = await Order.findById(order.id).orFail();
    const old = new Date(Date.now() - 8 * 86_400_000);
    await Order.updateOne({ id: o.id }, { $set: { history: o.history.map((h) => ({ ...h, at: old })) } });
    await open(token).expect(404);
  });
});

describe('a gift', () => {
  it('has no prices, no contents and no name when the buyer asks for that', async () => {
    const order = await sendPaid({ gift: true, message: 'Happy birthday!', showSender: false });
    const [hello] = textsTo(JUMA_FULL);
    expect(hello).toContain('Someone sent you a gift');
    // The key in the link is random, so it can hold any letters.
    expect(hello!.replace(/#\S+/, '')).not.toMatch(/KSh|Swahili|Samosa|M-Pesa/i);
    const page = (await open(tokenIn(hello!)).expect(200)).body;
    expect(page).toMatchObject({ gift: true, items: null, from: null, message: 'Happy birthday!' });
    const forShop = (await hassan.call('get', `/v1/business/orders/${order.id}`).expect(200)).body;
    expect(forShop).toMatchObject({
      forOther: { name: 'Juma Otieno', gift: true },
      recipient: { gift: true, message: 'Happy birthday!', phone: null },
      address: { estate: 'Nyali', house: null, landmark: '' },
    });
    expect((await ride(order.id)).job.drops[0]).toMatchObject({ gift: true });
  });

  it('can’t carry a link or a number in its message', async () => {
    const id = await add();
    for (const message of ['Claim at bit.ly/xyz', 'Send 500 to 0700 123 456', 'see https://x.y'])
      await send(id, { gift: true, message }).expect(400);
    await send(id, { gift: true, message: 'You are 40 today. See you at 7.30!' }).expect(201);
  });
});

describe('the shop’s own staff', () => {
  it('see the door and the number once they are the ones delivering', async () => {
    const order = await sendPaid();
    const look = async () => (await hassan.call('get', `/v1/business/orders/${order.id}`).expect(200)).body;
    expect((await look()).recipient.phone).toBeNull();
    await pack(order.id, 'own_staff');
    expect(await look()).toMatchObject({ recipient: { phone: JUMA_FULL }, address: { house: 'C7' } });
    await move(order.id, { status: 'on_the_way' }).expect(200);
    await settled();
    expect(textsTo(JUMA_FULL).at(-1)).toContain(order.deliveryPin);
    await move(order.id, { status: 'delivered', pin: order.deliveryPin }).expect(200);
  });
});

describe('changing who or where', () => {
  it('is free before the shop accepts and nobody has paid', async () => {
    const order = (await send(await add()).expect(201)).body;
    const res = await change(order.id, { house: 'D2', name: 'Juma O.' }).expect(200);
    expect(res.body).toMatchObject({
      address: { house: 'D2' },
      recipient: { name: 'Juma O.' },
      total: order.total,
    });
    expect(await OrderChange.find({ orderId: order.id })).toMatchObject([
      { changed: 'name, house', verified: 'session', byKind: 'customer' },
    ]);
  });

  it('needs a code to a new number once paid, and ends the old link and PIN', async () => {
    const order = await sendPaid();
    const old = tokenIn(textsTo(JUMA_FULL)[0]!);
    const next = { phone: '0733999888', name: 'Asha Ali' };
    expect(await codeOf(change(order.id, next))).toBe('CONFIRM_NEEDED');
    await askCode();
    expect(textsTo(BUYER).at(-1)).toContain('to confirm a delivery to someone else');
    expect(await codeOf(change(order.id, { ...next, code: '111111' }))).toBe('WRONG_CODE');
    const changed = (await change(order.id, { ...next, code: '246810' }).expect(200)).body;
    await settled();
    expect(changed.total).toBe(order.total);
    expect(changed.deliveryPin).not.toBe(order.deliveryPin);
    await open(old).expect(404);
    expect(textsTo(JUMA_FULL).at(-1)).toContain('no longer coming to you');
    const fresh = tokenIn(textsTo('254733999888')[0]!);
    expect((await open(fresh).expect(200)).body).toMatchObject({
      recipient: 'Asha Ali',
      pin: changed.deliveryPin,
    });
    expect(textsTo(BUYER).at(-1)).toContain('If this wasn’t you');

    // Written down for ever, without the numbers or the name.
    const [log] = await AuditLog.find({ subjectId: order.id, action: 'Changed who receives an order' });
    expect(log).toMatchObject({ actor: `customer:${amina.me.id}`, outcome: 'ok' });
    for (const row of [log, ...(await OrderChange.find({ orderId: order.id }))])
      expect(JSON.stringify(row)).not.toMatch(/733999888|733111222|Asha|Juma/);

    await ride(order.id);
    const confirm = (pin: string) => kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin });
    expect(await codeOf(confirm(order.deliveryPin))).toBe('WRONG_PIN');
    await confirm(changed.deliveryPin).expect(200);
  });

  it('needs a code for anything after the shop accepts, and stops once it is packed', async () => {
    const order = await sendPaid();
    await move(order.id, { status: 'accepted' }).expect(200);
    expect(await codeOf(change(order.id, { house: 'D2' }))).toBe('CONFIRM_NEEDED');
    await askCode();
    await change(order.id, { house: 'D2', code: '246810' }).expect(200);
    expect(await RiskEvent.count({ orderId: order.id, kind: 'late_change' })).toBe(1);
    await move(order.id, { status: 'preparing' }).expect(200);
    await move(order.id, { status: 'ready', deliveryMode: 'kiosk_rider' }).expect(200);
    expect(await codeOf(change(order.id, { house: 'D3', code: '246810' }))).toBe('TOO_LATE');
    expect((await Order.findById(order.id).orFail()).address?.house).toBe('D2');
  });

  it('never moves it to a place with another price, and only the buyer can do it', async () => {
    const order = (await send(await add({ location: { lng: 39.7, lat: -4.05 } })).expect(201)).body;
    expect(await codeOf(change(order.id, { estate: 'Likoni' }))).toBe('NEW_AREA');
    expect(await codeOf(change(order.id, { location: { lng: 39.72, lat: -4.05 } }))).toBe('NEW_AREA');
    await change(order.id, { location: { lng: 39.702, lat: -4.05 } }).expect(200);
    const other = await signIn(app, '0744000001', 'Zed');
    await other.call('put', `/v1/customer/orders/${order.id}/recipient`, juma).expect(404);
    await hassan.call('put', `/v1/customer/orders/${order.id}/recipient`, juma).expect(403);
    await change(order.id, { house: '1' }).expect(200);
    await change(order.id, { house: '2' }).expect(200);
    expect(await codeOf(change(order.id, { house: '3' }))).toBe('TOO_MANY_CHANGES');
  });
});

describe('unusual ordering', () => {
  const toNew = (n: number, extra: object = {}) =>
    add({ phone: `07331120${String(n).padStart(2, '0')}`, name: `Person ${n}` }).then((id) =>
      send(id, extra),
    );

  it('asks the buyer for a code after several different people, then carries on', async () => {
    await rules({ codeAfterPeople: 2 });
    await toNew(1).then((r) => expect(r.status).toBe(201));
    await toNew(2).then((r) => expect(r.status).toBe(201));
    const third = await add({ phone: '0733112003' });
    expect(await codeOf(send(third))).toBe('CONFIRM_NEEDED');
    // The same person again isn't one more person.
    const again = await send(await add({ phone: '0733112001' }));
    expect(again.status).toBe(201);
    await askCode();
    const { body } = await send(third, { confirmCode: '246810' }).expect(201);
    expect(await RiskEvent.find({})).toMatchObject([{ kind: 'many_people', orderId: body.id }]);
  });

  it('stops at the daily limit', async () => {
    await rules({ codeAfterPeople: 1, maxPeople: 1 });
    expect((await toNew(1)).status).toBe(201);
    expect((await toNew(2)).body.error.code).toBe('TOO_MANY_PEOPLE');
    expect((await toNew(3)).body.error.code).toBe('TOO_MANY_PEOPLE');
    expect(await RiskEvent.count({ kind: 'too_many' })).toBe(1);
  });

  it('asks for a code for a large first order, and after failed deliveries', async () => {
    await rules({ codeOver: 300 });
    expect((await toNew(1)).body.error.code).toBe('CONFIRM_NEEDED');
    await rules({ codeOver: 5000, codeAfterFails: 1 });
    const order = await sendPaid();
    await ride(order.id);
    await kevin.call('post', `/v1/rider/drops/${order.id}/fail`, { reason: 'no_answer' }).expect(200);
    expect((await toNew(2)).body.error.code).toBe('CONFIRM_NEEDED');
  });

  it('listens to a recipient who didn’t expect it, and stops the next order to them', async () => {
    const order = await sendPaid();
    const token = tokenIn(textsTo(JUMA_FULL)[0]!);
    expect((await say(token, 'not_expected').expect(200)).body.said).toEqual(['not_expected']);
    await say(token, 'not_expected').expect(200);
    await settled();
    expect(textsTo(BUYER).filter((x) => x.includes('aren’t expecting'))).toHaveLength(1);
    expect(await RiskEvent.count({ orderId: order.id })).toBe(1);
    // Nothing happens to the order by itself.
    expect((await details(order.id)).status).toBe('pending');
    expect(await codeOf(send(await add()))).toBe('RECIPIENT_SAID_NO');

    // Staff look, and it turns out to be nothing.
    const staff = await (await createAdmin(deps, 'operations', 'test-operations')).signIn(app);
    const { events } = (await staff.get('/v1/admin/risks').expect(200)).body;
    await staff
      .post(`/v1/admin/risks/${events[0].id}`, { outcome: 'innocent', reason: 'It was a surprise' })
      .expect(200);
    await staff.post(`/v1/admin/risks/${events[0].id}`, { outcome: 'watching', reason: 'Again' }).expect(409);
    await send(await add()).then((r) => expect(r.status).toBe(201));
  });
});

describe('when it goes wrong', () => {
  it('nobody answers: the buyer hears why and their money is waiting to go back', async () => {
    const order = await sendPaid();
    await ride(order.id);
    await kevin.call('post', `/v1/rider/drops/${order.id}/fail`, { reason: 'no_answer' }).expect(200);
    await settled();
    expect(textsTo(BUYER).at(-1)).toContain('couldn’t hand order');
    expect(textsTo(BUYER).at(-1)).toContain('Nobody answered');
    expect(textsTo(JUMA_FULL).at(-1)).toContain('isn’t coming');
    expect(await Refund.find({ orderId: order.id })).toMatchObject([
      { amount: order.total, status: 'requested' },
    ]);
  });

  it('wrong address: the recipient says so, staff correct the way there, and the rider sees it', async () => {
    const order = await sendPaid();
    const { job } = await ride(order.id);
    await say(tokenIn(textsTo(JUMA_FULL)[0]!), 'wrong_address').expect(200);
    const staff = await (await createAdmin(deps, 'operations', 'test-operations')).signIn(app);
    const path = `/v1/admin/orders/${order.id}`;
    const fix = { landmark: 'Next to the blue mosque', house: 'C8', reason: 'The recipient called' };
    await staff.post(`${path}/address`, { ...fix, phone: '0700123123' }).expect(400);
    await staff.post(`${path}/address`, fix).expect(200);
    const seen = (await kevin.call('get', `/v1/rider/jobs/${job.id}`).expect(200)).body;
    expect(seen.drops[0]).toMatchObject({
      landmark: 'Next to the blue mosque',
      house: 'C8',
      phone: JUMA_FULL,
    });
    const about = (await staff.get(path).expect(200)).body.recipient;
    expect(about).toMatchObject({
      changes: [{ by: 'test-operations', verified: 'staff', reason: 'The recipient called' }],
      risks: [{ kind: 'wrong_address', reviewed: false }],
    });
    expect(await AuditLog.exists({ subjectId: order.id, action: 'Corrected a recipient’s address' })).toBe(
      true,
    );
  });

  it('a photo stands in when they can’t give the PIN, and staff can see that', async () => {
    const order = await sendPaid();
    await ride(order.id);
    const key = await sendProof(app, kevin);
    await kevin.call('post', `/v1/rider/drops/${order.id}/photo`, { key }).expect(200);
    const staff = await (await createAdmin(deps, 'operations', 'test-operations')).signIn(app);
    expect((await staff.get(`/v1/admin/orders/${order.id}`).expect(200)).body.provedBy).toBe('photo');
  });

  it('a cancelled order gives the money back to the buyer, never the recipient', async () => {
    const order = await sendPaid();
    await amina.call('post', `/v1/customer/orders/${order.id}/cancel`).expect(200);
    await settled();
    expect(await Refund.find({ orderId: order.id })).toMatchObject([{ amount: order.total }]);
    expect(textsTo(JUMA_FULL).at(-1)).toContain('isn’t coming');
    // An unpaid one the recipient never heard of ends without a word to them.
    const quiet = (await send(await add({ phone: '0733222111' })).expect(201)).body;
    await amina.call('post', `/v1/customer/orders/${quiet.id}/cancel`).expect(200);
    await settled();
    expect(textsTo('254733222111')).toEqual([]);
  });

  it('an SMS that fails is shown to the buyer, who still has the link', async () => {
    deps.sms.send = async (phone) => {
      if (phone === JUMA_FULL) throw new Error('down');
    };
    const order = await sendPaid();
    expect(await details(order.id)).toMatchObject({
      status: 'pending',
      recipient: {
        notices: [{ kind: 'sent_to_you', sent: false }],
        link: `https://kiosk.example/r#${linkTokenOf(deps, order.id, 1)}`,
      },
    });
    expect(await RecipientNotice.count({ orderId: order.id })).toBe(1);
  });
});

describe('what staff can do', () => {
  it('follows their role, hides the recipient until asked with a reason, and is written down', async () => {
    const order = await sendPaid({ gift: true, message: 'For you' });
    const [ops, finance, marketing] = await Promise.all(
      ['operations', 'finance', 'marketing'].map(async (r) =>
        (await createAdmin(deps, r, `test-${r}`)).signIn(app),
      ),
    );
    const path = `/v1/admin/orders/${order.id}`;
    const seen = await ops!.get(path).expect(200);
    expect(seen.body).toMatchObject({
      forOther: true,
      gift: true,
      recipient: { name: 'Juma Otieno', hasMessage: true },
    });
    expect(seen.text).not.toMatch(/733111222|For you|\bC7\b/);
    expect(seen.text).not.toContain(order.deliveryPin + '"');
    const rows = async (view: string) =>
      (await ops!.get(`/v1/admin/orders?view=${view}`).expect(200)).body.rows.map(
        (r: { id: string }) => r.id,
      );
    expect(await rows('for_others')).toEqual([order.id]);
    expect(await rows('gifts')).toEqual([order.id]);
    expect(await rows('recipient_problem')).toEqual([]);
    expect((await ops!.get('/v1/admin/orders?q=0733111222').expect(200)).body.total).toBe(1);

    const ask = { kind: 'recipient', id: order.id, reason: 'The rider can’t find them' };
    const shown = (await ops!.post('/v1/admin/reveal', ask).expect(200)).text;
    expect(shown).toContain('0733 111 222');
    expect(shown).toContain('For you');
    expect(await AuditLog.exists({ subjectKind: 'order', subjectId: order.id, sensitive: true })).toBe(true);
    await finance!.post('/v1/admin/reveal', ask).expect(403);
    await marketing!.get(path).expect(403);
    await marketing!.get('/v1/admin/risks').expect(403);
    // Support may look, and can't close anything.
    const support = await (await createAdmin(deps, 'support', 'test-support')).signIn(app);
    await support.get('/v1/admin/risks').expect(200);
    await support
      .post(`/v1/admin/risks/${order.id}`, { outcome: 'innocent', reason: 'Not mine to say' })
      .expect(403);
    await finance!.post(`${path}/address`, { landmark: 'Somewhere', reason: 'Trying' }).expect(403);
  });

  it('shows patterns with an innocent reason beside each', async () => {
    const id = await add();
    const buyers = await Promise.all(
      [1, 2, 3, 4].map(async (n) => (await signIn(app, `074400001${n}`, `Buyer ${n}`)).me.id),
    );
    await send(id).expect(201);
    const o = await Order.findOne({ 'recipient.version': { $exists: true } }).orFail();
    for (const [n, customerId] of buyers.entries()) {
      const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = o;
      await Order.create({ ...copy, number: `K-9${n}`, clientKey: randomUUID(), customerId });
    }
    const staff = await (await createAdmin(deps, 'operations', 'test-operations')).signIn(app);
    const { patterns, counts } = (await staff.get('/v1/admin/risks?view=all').expect(200)).body;
    expect(counts.orders).toBe(5);
    expect(patterns).toMatchObject([
      { what: 'One number, many buyers', innocent: expect.stringContaining('birthday') },
    ]);
    expect(JSON.stringify(patterns)).not.toContain('733111222');
  });
});

describe('the recipient’s privacy', () => {
  it('ends with the buyer’s account, and their number isn’t in the open anywhere else', async () => {
    const order = await sendPaid({ message: 'Hi' });
    await move(order.id, { status: 'rejected', reason: 'Sold out' }).expect(200);
    await add({ phone: '0733222111' });
    expect(JSON.stringify(await dataOf(amina.me.id))).toContain('Juma Otieno');
    await amina.call('delete', '/v1/me', { confirmPhone: '0712345678' }).expect(200);
    expect(await Recipient.count({})).toBe(0);
    await acrossCountries(() => purgeDeletedAccounts(deps, new Date(Date.now() + 40 * 86_400_000)));
    const left = await Order.findById(order.id).orFail();
    expect(JSON.stringify(left)).not.toMatch(/Juma|733111222|Sea Breeze|"Hi"/);
    expect(left.total).toBe(order.total);
    await open(linkTokenOf(deps, order.id, 1)).expect(404);
  });

  it('is never touched by a store reviewer’s practice order', async () => {
    await Order.updateMany({}, { $set: { review: false } });
    const order = (await send(await add()).expect(201)).body;
    await Order.updateOne({ id: order.id }, { $set: { review: true } });
    await pay(order.id);
    expect(textsTo(JUMA_FULL)).toEqual([]);
  });
});
