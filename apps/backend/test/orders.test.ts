import { randomUUID } from 'node:crypto';
import type { PromotionType } from '@kiosk/shared-types';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transaction } from '../src/db';
import { createApp } from '../src/app';
import { Address, Promotion, PromotionUse, SavedProduct, StockMove, Zone } from '../src/models/commerce';
import { Account } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { completeOrder } from '../src/services/orders';
import { purgeDeletedAccounts } from '../src/services/purge';
import { setupReviewers, setupZones } from '../src/setup';
import { productionEnv, sendProof, settled, signIn, testDeps, type Client } from './helpers';

let deps = testDeps();
let app = createApp(deps);
let amina: Client;
let swahili: string;
let addressId: string;
const ids: Record<string, string> = {};

const pilau = (extra = {}) => ({
  productId: ids['Chicken Pilau']!,
  variant: 'Large',
  addons: ['Extra kachumbari'],
  qty: 1,
  ...extra,
});
const samosa = (qty = 2) => ({ productId: ids['Beef Samosa ×3']!, qty });
const basket = (extra = {}) => ({
  businessId: swahili,
  items: [pilau(), samosa()],
  fulfilment: 'delivery',
  addressId,
  ...extra,
});
const checkout = (extra = {}) => basket({ clientKey: randomUUID(), paymentMethod: 'cash', ...extra });
const place = (body = {}, who = amina) => who.call('post', '/v1/customer/orders', checkout(body));
const quote = (body = {}) => amina.call('post', '/v1/customer/orders/quote', basket(body));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00Z') }); // noon in Mombasa
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  for (const p of await Product.find()) ids[p.name] = p.id;
  swahili = (await Business.findOne({ name: /Swahili/ }))!.id;
  addressId = (await Address.findOne())!.id;
  amina = await signIn(app, '0712345678');
  return () => vi.useRealTimers();
});

describe('catalog', () => {
  const list = async (query = '') =>
    (await request(app).get(`/v1/catalog/businesses?${query}`).expect(200)).body;

  it('lets a guest browse nearest first', async () => {
    const { businesses } = await list('near=39.7195,-3.9945&sort=nearest');
    const distances = businesses.map((b: { distanceKm: number }) => b.distanceKm);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(businesses[0]).toMatchObject({ estate: 'Bamburi', deliveryFee: 60, openNow: true });
  });

  it('filters by category, opening hours, offers and text, including what a business sells', async () => {
    expect((await list('category=gas')).businesses).toHaveLength(1);
    const close = await list('near=39.717,-3.997&within=3');
    const distances = close.businesses.map((b: { distanceKm: number }) => b.distanceKm);
    expect(distances.length).toBeGreaterThan(0);
    expect(Math.max(...distances)).toBeLessThanOrEqual(3);
    expect(close.total).toBe(distances.length);
    expect(close.total).toBeLessThan((await list('near=39.717,-3.997')).total);
    expect((await list('q=pilau')).businesses.map((b: { name: string }) => b.name)).toEqual([
      'Swahili Bites Restaurant',
    ]);
    expect((await list('offers=true')).businesses[0].offer).toBe('10% off cooking oil');
    expect((await list('q=.*')).total).toBe(0);
    vi.setSystemTime(new Date('2026-12-22T00:30:00Z')); // 03:30
    expect((await list('open=true')).businesses.map((b: { name: string }) => b.name)).toEqual([
      'Three Roles Test Shop',
    ]);
  });

  it('hides suspended businesses and never exposes private fields', async () => {
    const page = await request(app).get(`/v1/catalog/businesses/${swahili}`).expect(200);
    expect(page.body).toMatchObject({ rating: 4.9, ratingCount: 312, minOrder: 300 });
    expect(Object.keys(page.body)).not.toEqual(expect.arrayContaining(['till', 'kraPin', 'commissionPct']));
    await Business.updateOne({ id: swahili }, { $set: { status: 'suspended' } });
    await request(app).get(`/v1/catalog/businesses/${swahili}`).expect(404);
    await place().expect(404);
    const { body } = await request(app).get('/v1/catalog/products?q=pilau').expect(200);
    expect(body.products).toEqual([]);
  });
});

describe('saved products', () => {
  const saved = async (who = amina) =>
    (await who.call('get', '/v1/customer/saved-products').expect(200)).body.products.map(
      (p: { name: string }) => p.name,
    );
  const save = (name: string, who = amina) => who.call('put', `/v1/customer/saved-products/${ids[name]}`);

  it('keeps each person’s own, once each, newest first', async () => {
    await save('Chicken Pilau').expect(200);
    vi.setSystemTime(new Date('2026-12-22T09:01:00Z'));
    await save('Beef Samosa ×3').expect(200);
    await save('Chicken Pilau').expect(200);
    expect(await saved()).toEqual(['Beef Samosa ×3', 'Chicken Pilau']);
    const other = await signIn(app, '0700000009');
    expect(await saved(other)).toEqual([]);
    await other.call('delete', `/v1/customer/saved-products/${ids['Chicken Pilau']}`).expect(200);
    expect(await saved()).toHaveLength(2);
    await amina.call('delete', `/v1/customer/saved-products/${ids['Beef Samosa ×3']}`).expect(200);
    expect(await saved()).toEqual(['Chicken Pilau']);
    await request(app).get('/v1/customer/saved-products').expect(401);
  });

  it('leaves out what is no longer sold, and lets the shop remove a product someone saved', async () => {
    await save('Chicken Pilau').expect(200);
    await save('Beef Samosa ×3').expect(200);
    await Product.updateOne({ id: ids['Beef Samosa ×3'] }, { $set: { available: false } });
    expect(await saved()).toEqual(['Chicken Pilau']);
    await save('Beef Samosa ×3').expect(404);
    await Business.updateOne({ id: swahili }, { $set: { status: 'suspended' } });
    expect(await saved()).toEqual([]);
    await save('Chicken Pilau').expect(404);
    await Product.deleteOne({ id: ids['Chicken Pilau'] });
    expect(await SavedProduct.count({})).toBe(1);
  });

  it('goes with the account', async () => {
    await save('Chicken Pilau').expect(200);
    await Order.updateMany({}, { $set: { status: 'completed' } });
    await amina.call('delete', '/v1/me', { confirmPhone: '0712345678' }).expect(200);
    expect(await SavedProduct.count({})).toBe(0);
  });
});

describe('pricing', () => {
  it('matches the design: order K-2051 with launch fees', async () => {
    const res = await quote({ code: 'karibu' }).expect(200);
    expect(res.body).toMatchObject({
      subtotal: 930,
      deliveryFee: 110,
      serviceFee: 15,
      discount: 50,
      total: 1005,
    });
  });

  it('ignores prices, totals and status sent by the client', async () => {
    const res = await place({
      items: [{ ...pilau(), price: 1, unitPrice: 1 }],
      subtotal: 1,
      total: 1,
      discount: 999,
      deliveryFee: 0,
      paymentStatus: 'paid',
      status: 'delivered',
      customerId: 'f'.repeat(24),
    }).expect(201);
    expect(res.body).toMatchObject({
      subtotal: 630,
      deliveryFee: 110,
      serviceFee: 15,
      discount: 0,
      total: 755,
      paymentStatus: 'unpaid',
      status: 'pending',
    });
    const saved = (await Order.findOne())!;
    expect(String(saved.customerId)).toBe(amina.me.id);
    expect(saved).toMatchObject({ total: 755, commissionPct: 10, commission: 63 });
  });

  it('refuses to charge a total the customer didn’t see', async () => {
    const res = await place({ expectedTotal: 900 }).expect(409);
    expect(res.body.error.code).toBe('PRICE_CHANGED');
    expect(await Order.count()).toBe(0);
  });

  it('refuses unknown sizes, extras, other businesses’ products and silly quantities', async () => {
    await quote({ items: [pilau({ variant: 'Huge' })] }).expect(409);
    await quote({ items: [pilau({ variant: undefined })] }).expect(409);
    await quote({ items: [pilau({ addons: ['Free gold'] })] }).expect(409);
    await quote({ items: [{ productId: ids['Bar soap'], qty: 1 }] }).expect(409);
    for (const qty of [0, -1, 1.5, 1000]) await quote({ items: [samosa(qty)] }).expect(400);
  });

  it('takes commission on the discounted price for business offers, the full price for KIOSK codes', async () => {
    const offer = await Promotion.create({
      businessId: swahili,
      name: 'Half-price samosas',
      type: 'percent',
      value: 50,
      productIds: [ids['Beef Samosa ×3']!],
      startsAt: new Date(0),
      endsAt: new Date('2030-01-01'),
    });
    const res = await place({ code: 'KARIBU' }).expect(201);
    // 930 − 150 offer − 50 code + 110 delivery + 15 service
    expect(res.body).toMatchObject({ subtotal: 930, discount: 200, total: 855 });
    const order = (await Order.findOne())!;
    expect(order.commission).toBe(Math.round((930 - 150) * 0.1));
    expect((await Promotion.findById(offer.id))!).toMatchObject({ spent: 150, redemptions: 1 });
  });

  it.each([
    ['fixed', 40, 80], // 40 off each of 2
    ['bogo', 0, 150], // one of 2 free
    ['deal', 100, 100], // 150 → 100, twice
  ])('works out a %s offer', async (type, value, discount) => {
    await Promotion.create({
      businessId: swahili,
      name: type,
      type: type as PromotionType,
      value,
      productIds: [ids['Beef Samosa ×3']!],
      startsAt: new Date(0),
      endsAt: new Date('2030-01-01'),
    });
    expect((await quote()).body.discount).toBe(discount);
  });

  it('gives free delivery only over the minimum, in the right estates', async () => {
    const small = await quote({ code: 'FREEDEL' }).expect(400);
    expect(small.body.error.message).toContain('1,500');
    const big = await quote({ code: 'FREEDEL', items: [pilau({ qty: 3 })] }).expect(200);
    expect(big.body).toMatchObject({ subtotal: 1890, deliveryFee: 110, discount: 110, total: 1910 });
    await Address.updateOne({}, { $set: { estate: 'Likoni' } });
    await quote({ code: 'FREEDEL', items: [pilau({ qty: 3 })] }).expect(400);
  });

  it('accepts a first-order code once per phone, even at the same moment or after deleting the account', async () => {
    const both = await Promise.all([place({ code: 'KARIBU' }), place({ code: 'KARIBU' })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    await Order.updateMany({}, { $set: { status: 'delivered' } });
    await amina.call('delete', '/v1/me', { confirmPhone: '0712345678' }).expect(200);
    amina = await signIn(app, '0712345678');
    await quote({ code: 'KARIBU', addressId: undefined }).expect(400);
  });

  it('never spends more than a code’s budget', async () => {
    await Promotion.updateOne({ code: 'KARIBU' }, { $set: { budget: 60, firstOrderOnly: false } });
    const all = await Promise.all([1, 2, 3].map(() => place({ code: 'KARIBU' })));
    expect(all.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await Promotion.findOne({ code: 'KARIBU' }))!.spent).toBe(50);
  });
});

describe('placing an order', () => {
  it('checks minimum, hours, age, prescription, delivery area and address ownership', async () => {
    await Business.updateMany({}, { $set: { takesScheduled: true } });
    const code = async (body: object) => (await place(body)).body.error?.code;
    expect(await code({ items: [samosa(1)] })).toBe('BELOW_MINIMUM');
    expect(await code({ addressId: undefined })).toBe('ADDRESS_REQUIRED');
    expect(await code({ scheduledFor: '2026-12-22T09:05:00.000Z' })).toBe('BAD_TIME');
    expect(await code({ scheduledFor: '2026-12-23T00:00:00.000Z' })).toBe('CLOSED'); // 03:00
    const pharmacy = (await Business.findOne({ name: 'Family Pharmacy' }))!.id;
    expect(
      await code({ businessId: pharmacy, items: [{ productId: ids['Amoxicillin 500mg'], qty: 1 }] }),
    ).toBe('PRESCRIPTION');
    const mtwapa = (await Business.findOne({ name: /Mtwapa/ }))!.id;
    const beer = { businessId: mtwapa, items: [{ productId: ids['Tusker Lager 500ml'], qty: 1 }] };
    // Nothing with a minimum age is sold until the rules for it are in place. See neighbourhood.test.ts.
    expect(await code({ ...beer, confirmAdult: true })).toBe('RESTRICTED_OFF');
    await Zone.updateOne({ estate: 'Bamburi' }, { $set: { active: false } });
    expect(await code({})).toBe('NO_DELIVERY');
    const other = await signIn(app, '0700000009', 'Someone Else');
    await place({}, other).expect(404);
    await place({ fulfilment: 'pickup' }, other).expect(201);
    await place({ scheduledFor: '2026-12-23T09:00:00.000Z', fulfilment: 'pickup' }).expect(201);
  });

  it('places one order for a double tap', async () => {
    const body = checkout();
    const taps = await Promise.all([1, 2, 3].map(() => amina.call('post', '/v1/customer/orders', body)));
    expect(taps.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(taps.map((r) => r.body.id)).size).toBe(1);
    expect((await Product.findById(ids['Beef Samosa ×3']!))!.stock).toBe(58);
  });

  it('never sells more than there is, and undoes the whole order if one item runs out', async () => {
    await Product.updateOne({ id: ids['Beef Samosa ×3'] }, { $set: { stock: 5 } });
    const results = await Promise.all(Array.from({ length: 6 }, () => place()));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect((await Product.findById(ids['Beef Samosa ×3']!))!.stock).toBe(1);
    expect((await Product.findById(ids['Chicken Pilau']!))!.stock).toBe(38);
    expect(await StockMove.count()).toBe(4);
    expect(await Order.count()).toBe(2);
  });

  it('counts the same product on two lines together', async () => {
    await Product.updateOne({ id: ids['Chicken Pilau'] }, { $set: { stock: 3 } });
    await place({ items: [pilau({ qty: 2 }), pilau({ qty: 2, variant: 'Regular' })] }).expect(409);
  });
});

describe('the life of an order', () => {
  let hassan: Client;
  const move = (id: string, body: object) => hassan.call('post', `/v1/business/orders/${id}/status`, body);
  beforeEach(async () => {
    hassan = await signIn(app, '0722000002');
  });

  it('goes step by step, and only forwards', async () => {
    const { id, deliveryPin: pin } = (await place().expect(201)).body;
    await move(id, { status: 'preparing' }).expect(409);
    await move(id, { status: 'accepted' }).expect(200);
    await move(id, { status: 'accepted' }).expect(409);
    await amina.call('post', `/v1/customer/orders/${id}/cancel`).expect(409);
    await move(id, { status: 'preparing' }).expect(200);
    await move(id, { status: 'ready', deliveryMode: 'pickup' }).expect(409);
    await move(id, { status: 'ready', deliveryMode: 'own_staff' }).expect(200);
    await move(id, { status: 'delivered', pin }).expect(409);
    await move(id, { status: 'on_the_way' }).expect(200);
    const done = await move(id, { status: 'delivered', pin }).expect(200);
    expect(done.body.paymentStatus).toBe('paid');
    expect(done.body.history).toHaveLength(6);
    await amina.call('post', `/v1/customer/orders/${id}/rating`, { rating: 5 }).expect(200);
    await amina.call('post', `/v1/customer/orders/${id}/rating`, { rating: 1 }).expect(409);
    expect((await Business.findById(swahili))!.ratingCount).toBe(313);
  });

  it.each(['own_staff', 'pickup'])('is finished by the shop only with the PIN: %s', async (deliveryMode) => {
    const how = deliveryMode === 'pickup' ? { fulfilment: 'pickup' } : {};
    const { id, deliveryPin: pin } = (await place(how).expect(201)).body;
    const refused = async (body: object, code: string) =>
      expect((await move(id, { status: 'delivered', ...body })).body.error.code).toBe(code);
    for (const status of ['accepted', 'preparing']) await move(id, { status }).expect(200);
    await move(id, { status: 'ready', deliveryMode }).expect(200);
    if (deliveryMode === 'own_staff') await move(id, { status: 'on_the_way' }).expect(200);
    // The customer can still read it out, and the shop is never told it.
    const mine = (await amina.call('get', `/v1/customer/orders/${id}`).expect(200)).body;
    expect(mine.deliveryPin).toBe(pin);
    await refused({}, 'PIN_NEEDED');
    const wrong = String((Number(pin) + 1) % 10_000).padStart(4, '0');
    for (let i = 0; i < 5; i++) await refused({ pin: wrong }, 'WRONG_PIN');
    await refused({ pin }, 'RATE_LIMITED');
    await refused({ photo: 'proof/6b2e7b948bc135a394678a67/x.jpg' }, 'BAD_FILE');
    const order = await Order.findById(id).orFail();
    expect([order.status === 'delivered', order.paymentStatus]).toEqual([false, 'unpaid']);
    const photo = await sendProof(app, hassan);
    const done = (await move(id, { status: 'delivered', photo }).expect(200)).body;
    expect(done).toMatchObject({ status: 'delivered', paymentStatus: 'paid' });
    expect(JSON.stringify(done)).not.toContain('proof/');
    const kept = await Order.findById(id).orFail();
    expect(kept.proofPhotoKey).toBe(photo);
    expect(kept.flags).toEqual(['photo_proof', 'cash_without_pin']);
    expect((await amina.call('get', `/v1/customer/orders/${id}`)).body.deliveryPin).toBeNull();
  });

  it('won’t let a business finish a KIOSK rider’s delivery', async () => {
    const { id, deliveryPin: pin } = (await place()).body;
    await move(id, { status: 'accepted' });
    await move(id, { status: 'preparing' });
    await move(id, { status: 'ready', deliveryMode: 'kiosk_rider' }).expect(200);
    await move(id, { status: 'on_the_way' }).expect(409);
    await move(id, { status: 'delivered', pin }).expect(409);
  });

  it('shows the delivery PIN to the customer only', async () => {
    const placed = (await place()).body;
    expect(placed.deliveryPin).toMatch(/^\d{4}$/);
    const again = await amina.call('get', `/v1/customer/orders/${placed.id}`).expect(200);
    expect(again.body.deliveryPin).toBe(placed.deliveryPin);
    const seen = await hassan.call('get', `/v1/business/orders/${placed.id}`).expect(200);
    expect(JSON.stringify(seen.body)).not.toMatch(/pin/i);
    expect(JSON.stringify(await Order.findOne().select('+deliveryPinHash'))).not.toContain(
      `"${placed.deliveryPin}"`,
    );
  });

  it('hides an M-Pesa order from the business until it is paid', async () => {
    const { id } = (await place({ paymentMethod: 'mpesa' })).body;
    expect((await hassan.call('get', '/v1/business/orders')).body.orders).toEqual([]);
    await move(id, { status: 'accepted' }).expect(404);
    await Order.updateOne({ id: id }, { $set: { paymentStatus: 'paid' } });
    await move(id, { status: 'accepted' }).expect(200);
  });

  it('returns stock and the code when an order is rejected, and opens a refund if it was paid', async () => {
    const { id } = (await place({ code: 'KARIBU', paymentMethod: 'mpesa' })).body;
    await Order.updateOne({ id: id }, { $set: { paymentStatus: 'paid' } });
    await move(id, { status: 'rejected' }).expect(400);
    await move(id, { status: 'rejected', reason: 'Kitchen closed early' }).expect(200);
    expect((await Product.findById(ids['Beef Samosa ×3']!))!.stock).toBe(60);
    expect(await PromotionUse.count()).toBe(0);
    expect(await Refund.find()).toMatchObject([{ amount: 1005, status: 'requested' }]);
    const seen = await amina.call('get', `/v1/customer/orders/${id}`);
    expect(seen.body).toMatchObject({ reason: 'Kitchen closed early', deliveryPin: null });
    await quote({ code: 'KARIBU' }).expect(200);
  });

  it('settles one winner when accept and cancel race', async () => {
    const { id } = (await place()).body;
    const [accept, cancel] = await Promise.all([
      move(id, { status: 'accepted' }),
      amina.call('post', `/v1/customer/orders/${id}/cancel`),
    ]);
    expect([accept.status, cancel.status].sort()).toEqual([200, 409]);
  });

  it('adds cash to what the rider owes, once', async () => {
    const { id } = (await place()).body;
    const riderId = (await Rider.findOne())!.id;
    await Order.updateOne(
      { id: id },
      { $set: { riderId, status: 'on_the_way', deliveryMode: 'kiosk_rider' } },
    );
    const finish = () => transaction((s) => completeOrder({ id: id }, ['on_the_way'], 'test', s));
    await finish();
    await expect(finish()).rejects.toThrow();
    expect((await Rider.findById(riderId))!.cashInHand).toBe(1055);
  });

  it('caps refund requests at what was paid', async () => {
    const { id } = (await place()).body;
    const ask = (amount?: number) =>
      amina.call('post', '/v1/customer/refunds', { orderId: id, amount, reason: 'One samosa missing' });
    await ask(150).expect(409);
    await Order.updateOne({ id: id }, { $set: { paymentStatus: 'paid', status: 'delivered' } });
    const both = await Promise.all([ask(600), ask(600)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await ask().expect(201);
    expect((await amina.call('get', '/v1/customer/refunds')).body.refunds).toHaveLength(2);
  });

  it('still opens for the business after the customer’s data is purged', async () => {
    const { id } = (await place()).body;
    await Order.updateOne({ id: id }, { $set: { status: 'delivered' } });
    await amina.call('delete', '/v1/me', { confirmPhone: '0712345678' }).expect(200);
    expect(await Address.count()).toBe(0);
    await purgeDeletedAccounts(deps, new Date(Date.now() + 31 * 86_400_000));
    const seen = await hassan.call('get', `/v1/business/orders/${id}`).expect(200);
    expect(seen.body).toMatchObject({ customer: { phone: null }, address: { building: '' } });
  });
});

describe('inventory', () => {
  it('logs every change and never goes below zero', async () => {
    const owner = await signIn(app, '0722000001');
    const adjust = (change: number, reason = 'restock', id = ids.Eggs) =>
      owner.call('post', `/v1/business/inventory/${id}/adjust`, { change, reason });
    expect((await adjust(10).expect(200)).body.stock).toBe(13);
    await adjust(-14, 'damaged').expect(409);
    await adjust(5, 'restock', ids['Chicken Pilau']).expect(404);
    const cashier = await signIn(app, '0733410220');
    await cashier.call('get', '/v1/business/inventory/history').expect(403);
    const { moves } = (await owner.call('get', '/v1/business/inventory/history').expect(200)).body;
    expect(moves).toEqual([
      expect.objectContaining({ product: 'Eggs', change: 10, balance: 13, by: 'Wanjiku Kamau' }),
    ]);
  });
});

it('keeps store reviewers and real businesses apart', async () => {
  const reviewDeps = testDeps({
    REVIEW_LOGINS: JSON.stringify([
      { phone: '0711000003', code: '135790', expiresAt: '2030-01-01T00:00:00Z' },
    ]),
  });
  const reviewApp = createApp(reviewDeps);
  await Business.updateOne({ name: 'Three Roles Test Shop' }, { $set: { review: true } });
  const reviewer = await signIn(reviewApp, '0711000003');
  const visible = async (client?: Client) => {
    const req = request(reviewApp).get('/v1/catalog/businesses');
    if (client) req.set('Authorization', `Bearer ${client.token}`);
    return (await req.expect(200)).body.businesses.map((b: { name: string }) => b.name);
  };
  expect(await visible(reviewer)).toEqual(['Three Roles Test Shop']);
  expect(await visible()).not.toContain('Three Roles Test Shop');
  expect((await Account.findById(reviewer.me.id))!.phone).toBe('254711000003');
  await reviewer
    .call('post', '/v1/customer/orders/quote', {
      businessId: swahili,
      items: [samosa()],
      fulfilment: 'pickup',
    })
    .expect(404);
});

it('lets a store reviewer run a whole order alone in production', async () => {
  const REVIEW_LOGINS = JSON.stringify([
    { phone: '0799000900', code: '135790', expiresAt: '2030-01-01T00:00:00Z' },
  ]);
  const live = testDeps({ REVIEW_LOGINS }, productionEnv);
  const app = createApp(live);
  expect(await setupReviewers(live.env.REVIEW_LOGINS)).toBe(1);
  await setupReviewers(live.env.REVIEW_LOGINS);
  expect(await Business.count({ review: true })).toBe(1);
  expect(await setupZones()).toBe(0);

  await request(app).post('/v1/auth/otp').send({ phone: '0799000900' }).expect(200);
  const { token } = (
    await request(app).post('/v1/auth/verify').send({ phone: '0799000900', code: '135790' }).expect(200)
  ).body;
  const call = (method: 'get' | 'post', path: string, body?: object) =>
    request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);
  const as = (role: string) => call('post', '/v1/me/role', { role }).expect(200);

  await as('customer');
  const shop = (await call('get', '/v1/catalog/businesses').expect(200)).body.businesses[0];
  const product = await Product.findOne({ businessId: shop.id }).orFail();
  const address = await Address.findOne({ landmark: 'Test address for app review' }).orFail();
  const basket = {
    businessId: shop.id,
    items: [{ productId: product.id, qty: 1 }],
    fulfilment: 'delivery',
    addressId: address.id,
  };
  const quote = (await call('post', '/v1/customer/orders/quote', basket).expect(200)).body;
  const order = (
    await call('post', '/v1/customer/orders', {
      ...basket,
      paymentMethod: 'cash',
      expectedTotal: quote.total,
      clientKey: randomUUID(),
    }).expect(201)
  ).body;

  await as('business');
  for (const body of [
    { status: 'accepted' },
    { status: 'preparing' },
    { status: 'ready', deliveryMode: 'kiosk_rider' },
  ])
    await call('post', `/v1/business/orders/${order.id}/status`, body).expect(200);

  await as('rider');
  // The app sends no position from outside Kenya, so the rider's home estate counts.
  await call('post', '/v1/rider/status', { status: 'online' }).expect(200);
  const { offers } = (await call('get', '/v1/rider/jobs').expect(200)).body;
  expect(offers).toHaveLength(1);
  await settled();
  expect(live.sent).toEqual([]);
});
