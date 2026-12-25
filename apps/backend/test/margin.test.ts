import type { AdminRole } from '@kiosk/shared-types';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DocOf } from '../src/database/model';
import { transaction } from '../src/db';
import { createApp, type Deps } from '../src/app';
import { AdminUser, AuditLog } from '../src/models/admin';
import { Address, Counter } from '../src/models/commerce';
import { ConfigVersion, LedgerEntry } from '../src/models/finance';
import { Business, Order, Product } from '../src/models/marketplace';
import { seed } from '../src/seed';
import { configAt, saveConfig } from '../src/services/config';
import { balance, trialBalance } from '../src/services/ledger';
import { createAdmin, oneIsEnough, signIn, testDeps, type Client } from './helpers';

let deps: Deps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let hassan: Client;
let kevin: Client;
let shop: DocOf<typeof Business>;
let addressId: string;
let samosa: string;

const set = (key: Parameters<typeof saveConfig>[0], value: object) =>
  transaction((s) => saveConfig(key, value, new Date(), 'boss@kiosk.co.ke', undefined, s));
const subsidy = (over: object = {}, minimumMargin = 0) =>
  set('deliveryMargin', {
    minimumMargin,
    subsidy: { on: true, budget: 1000, period: 'month', maxPerOrder: 50, ...over },
  });
/** The seed adds demo staff with the same emails. */
const staff = async (role: AdminRole) => {
  await AdminUser.deleteMany({ role });
  return (await createAdmin(deps, role)).signIn(app);
};
const spent = async () => (await Counter.findOne({ id: /^subsidy:/ }))?.value ?? 0;

/** Moves the customer due north of the shop, so the distance is known. */
const liveAt = async (km: number) => {
  const [lng, lat] = shop.location!.coordinates as [number, number];
  await Address.updateOne(
    { id: addressId },
    { $set: { location: { type: 'Point', coordinates: [lng, lat + km / 111.195] } } },
  );
};

beforeEach(async () => {
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  addressId = (await Address.findOne().orFail()).id;
  samosa = (await Product.findOne({ name: 'Beef Samosa ×3' }).orFail()).id;
  [amina, hassan, kevin] = await Promise.all([
    signIn(app, '0712345678'),
    signIn(app, '0722000002'),
    signIn(app, '0798551220'),
  ]);
  await liveAt(1.5);
  await subsidy();
});

const basket = (extra: object = {}) => ({
  businessId: shop.id,
  items: [{ productId: samosa, qty: 4 }],
  fulfilment: 'delivery',
  addressId,
  ...extra,
});
const tryPlace = (extra: object = {}) =>
  amina.call('post', '/v1/customer/orders', {
    ...basket(extra),
    clientKey: randomUUID(),
    paymentMethod: 'cash',
    ...extra,
  });
const place = async (extra: object = {}) => {
  const res = await tryPlace(extra);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return {
    ...(res.body as { id: string; deliveryPin: string }),
    doc: await Order.findById(res.body.id).orFail(),
  };
};
const move = (id: string, body: object) => hassan.call('post', `/v1/business/orders/${id}/status`, body);
const ready = async (id: string, deliveryMode = 'kiosk_rider') => {
  await move(id, { status: 'accepted' }).expect(200);
  await move(id, { status: 'preparing' }).expect(200);
  return move(id, { status: 'ready', deliveryMode });
};
const ride = async (orders: { id: string; deliveryPin: string }[]) => {
  for (const o of orders) expect((await ready(o.id)).status).toBe(200);
  await kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
  const { offers } = (await kevin.call('get', '/v1/rider/jobs').expect(200)).body;
  const { id } = offers[0];
  await kevin.call('post', `/v1/rider/jobs/${id}/accept`).expect(200);
  await kevin.call('post', `/v1/rider/jobs/${id}/pickup`).expect(200);
  let body;
  for (const o of orders)
    ({ body } = await kevin
      .call('post', `/v1/rider/drops/${o.id}/confirm`, { pin: o.deliveryPin })
      .expect(200));
  return body as { earnings: number };
};

describe('accepting an order', () => {
  it('works out what the delivery makes, flags it and sets the subsidy aside', async () => {
    const { doc } = await place();
    expect(doc.economics).toMatchObject({
      fee: 60,
      riderPay: 75,
      processing: 0,
      operating: 0,
      margin: -15,
      shortfall: 15,
    });
    expect(doc.subsidy).toMatchObject({ reserved: 15 });
    expect(doc.flags).toEqual(['rider_pay_over_fee', 'delivery_subsidised']);
    expect(await spent()).toBe(15);
  });

  it('needs no subsidy when the delivery pays for itself', async () => {
    await liveAt(7);
    const { doc } = await place();
    expect(doc.economics).toMatchObject({ fee: 140, riderPay: 130, margin: 10, shortfall: 0 });
    expect(doc.subsidy).toBeUndefined();
    expect(doc.flags).toEqual([]);
  });

  it.each([
    ['the subsidy is off', () => set('deliveryMargin', { subsidy: { on: false } })],
    ['one order needs more than allowed', () => subsidy({ maxPerOrder: 14 })],
    ['the budget is too small', () => subsidy({ budget: 14 })],
    ['costs push it past the limit', () => set('costs', { operatingPerDelivery: 40 })],
  ])('refuses a loss when %s, at the basket and at checkout', async (_why, change) => {
    await change();
    const quote = await amina.call('post', '/v1/customer/orders/quote', basket()).expect(409);
    expect(quote.body.error.code).toBe('DELIVERY_NOT_COVERED');
    // The customer is told what to do, not what KIOSK earns.
    expect(quote.text).not.toMatch(/margin|subsid|KSh/i);
    expect((await tryPlace()).status).toBe(409);
    expect(await Order.count({ customerId: amina.me.id, status: 'pending', 'economics.fee': 60 })).toBe(0);
    await tryPlace({ fulfilment: 'pickup', addressId: undefined }).then((r) => expect(r.status).toBe(201));
  });

  it('holds deliveries to the minimum margin', async () => {
    await liveAt(5);
    await set('deliveryMargin', { minimumMargin: 5, subsidy: { on: false } });
    expect((await tryPlace()).body.error.code).toBe('DELIVERY_NOT_COVERED');
    await subsidy({}, 5);
    expect((await place()).doc.subsidy).toMatchObject({ reserved: 5 });
  });

  it('never spends more than the budget when orders arrive together', async () => {
    await subsidy({ budget: 40 });
    const results = await Promise.all(Array.from({ length: 5 }, () => tryPlace()));
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409, 409, 409]);
    expect(await spent()).toBe(30);
  });

  it('makes free delivery use the budget too', async () => {
    await set('delivery', { freeOver: 500 });
    expect((await tryPlace()).status).toBe(409);
    await subsidy({ maxPerOrder: 75 });
    expect((await place()).doc).toMatchObject({ deliveryFee: 0, subsidy: { reserved: 75 } });
  });
});

describe('after the order', () => {
  it('books the subsidy as its own promotional cost, never as revenue', async () => {
    const order = await place();
    expect((await ride([order])).earnings).toBe(75);
    const entry = await LedgerEntry.findOne({ type: 'delivery_subsidy' }).orFail();
    expect(entry).toMatchObject({ debit: 'delivery_subsidy_cost', credit: 'rider_cost', amount: 15 });
    expect(await balance('delivery_revenue')).toBe(60);
    expect(await balance('rider_cost')).toBe(60);
    expect(await balance('rider_payable')).toBe(75);
    expect((await trialBalance()).balanced).toBe(true);
    expect((await Order.findById(order.id).orFail()).subsidy).toMatchObject({ reserved: 15, used: 15 });

    const finance = await staff('finance');
    const { body } = await finance.get('/v1/admin/finance').expect(200);
    expect(body.summary).toMatchObject({
      deliveryFees: 60,
      riderPayments: 75,
      deliveryMargin: -15,
      deliverySubsidies: 15,
      grossRevenue: 60 + 15,
      netRevenue: 60 + 15 - 15,
    });
    expect(body.subsidy).toMatchObject({ on: true, budget: 1000, used: 15 });
    const seen = await finance.get(`/v1/admin/orders/${order.id}`);
    if (seen.status === 200) expect(seen.body.subsidy).toEqual({ reserved: 15, used: 15 });
  });

  it('gives back what a shared trip didn’t need', async () => {
    const orders = [await place(), await place()];
    expect(await spent()).toBe(30);
    // 75 for the first and 40 for one at the same door: 115 against 120 in fees.
    expect((await ride(orders)).earnings).toBe(115);
    expect(await spent()).toBe(0);
    expect(await LedgerEntry.count({ type: 'delivery_subsidy' })).toBe(0);
  });

  it('gives it all back when the order is cancelled or the shop delivers', async () => {
    const [a, b] = [await place(), await place()];
    await amina.call('post', `/v1/customer/orders/${a.id}/cancel`).expect(200);
    expect(await spent()).toBe(15);
    expect((await ready(b.id, 'own_staff')).status).toBe(200);
    await move(b.id, { status: 'on_the_way' }).expect(200);
    await move(b.id, { status: 'delivered', pin: b.deliveryPin }).expect(200);
    expect(await spent()).toBe(0);
    expect(await balance('delivery_subsidy_cost')).toBe(0);
  });

  it('won’t send a KIOSK rider for an order that was never costed', async () => {
    await Business.updateOne({ id: shop.id }, { $set: { deliveryModes: ['own_staff'] } });
    const { id, doc } = await place();
    expect(doc.economics).toBeUndefined();
    expect((await ready(id)).body.error.code).toBe('OWN_DELIVERY');
  });
});

describe('changing prices', () => {
  const boss = () => staff('super_admin');
  const note = 'Agreed with the owner';
  beforeEach(oneIsEnough);

  it('warns about losses and saves them only when someone accepts them', async () => {
    const admin = await boss();
    const value = { firstDrop: { bands: [{ upToKm: 8, pay: 90 }], perKmBeyond: 25 } };
    const refused = await admin.put('/v1/admin/settings/riderPay', { value, note }).expect(409);
    expect(refused.body.error).toMatchObject({ code: 'NEGATIVE_MARGIN' });
    expect(refused.body.error.message).toContain('0 to 2 km (− KSh 30)');
    expect((await configAt('riderPay')).firstDrop.bands).toHaveLength(4);
    const saved = await admin
      .put('/v1/admin/settings/riderPay', { value, note, acceptLoss: true })
      .expect(200);
    expect(saved.body.margins.rows[0]).toMatchObject({
      label: '0 to 2 km',
      fee: 60,
      riderPay: 90,
      margin: -30,
    });
    expect(await AuditLog.count({ target: /accepting a loss on: 0 to 2 km/ })).toBe(1);
  });

  it('saves without a warning when every distance pays for itself', async () => {
    const value = {
      bands: [
        { upToKm: 4, fee: 90 },
        { upToKm: 8, fee: 140 },
      ],
    };
    const { body } = await (await boss()).put('/v1/admin/settings/delivery', { value, note }).expect(200);
    expect(body.margins.refused).toEqual([]);
  });

  it('tells staff when deliveries are being refused', async () => {
    await set('deliveryMargin', { subsidy: { on: false } });
    const { body } = await (await boss()).get('/v1/admin/overview').expect(200);
    const alert = body.attention.find((a: { title: string }) => a.title.includes('refused'));
    expect(alert.detail).toContain('0 to 2 km; 2 to 4 km');
  });

  it('keeps everyone but a super admin out', async () => {
    for (const role of ['operations', 'finance'] as const) {
      const admin = await staff(role);
      await admin.put('/v1/admin/settings/deliveryMargin', { value: {}, acceptLoss: true }).expect(403);
    }
  });

  it('still reads rider pay saved before there were distance bands', async () => {
    await ConfigVersion.create({
      key: 'riderPay',
      value: { firstDrop: 150, extraDrop: 130, includedKm: 5, perExtraKm: 10, failedDrop: 60 },
      effectiveFrom: new Date(),
      by: 'old',
    });
    expect(await configAt('riderPay')).toMatchObject({
      firstDrop: { bands: [{ upToKm: 5, pay: 150 }], perKmBeyond: 10 },
      extraDrop: { base: 130, perKm: 0 },
      failedDrop: 60,
    });
  });
});
