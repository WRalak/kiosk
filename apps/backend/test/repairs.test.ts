import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DocOf } from '../src/database/model';
import { createApp } from '../src/app';
import { rows } from '../src/db';
import { Address, Promotion } from '../src/models/commerce';
import { Job } from '../src/models/delivery';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Payment, Refund } from '../src/models/payments';
import { RiskEvent } from '../src/models/recipients';
import { OrderEvent, Shortage } from '../src/models/trust';
import { seed } from '../src/seed';
import { balance } from '../src/services/ledger';
import { handleCallback } from '../src/services/payments';
import { createAdmin, sendProof, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client, hassan: Client, kevin: Client;
let shop: DocOf<typeof Business>, samosa: DocOf<typeof Product>;
let addressId: string;

beforeEach(async () => {
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
  addressId = (await Address.findOne().orFail()).id;
  [amina, hassan, kevin] = await Promise.all([
    signIn(app, '0712345678'),
    signIn(app, '0722000002'),
    signIn(app, '0798551220'),
  ]);
});

/** Four samosas at 150, 110 delivery and 15 service: 725. */
const place = async (extra: object = {}) => {
  const res = await amina.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items: [{ productId: samosa.id, qty: 4 }],
    fulfilment: 'delivery',
    addressId,
    paymentMethod: 'cash',
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; deliveryPin: string; total: number };
};
const move = (id: string, body: object, who = hassan) =>
  who.call('post', `/v1/business/orders/${id}/status`, body);
const started = async (extra: object = {}) => {
  const order = await place(extra);
  await move(order.id, { status: 'accepted' }).expect(200);
  await move(order.id, { status: 'preparing' }).expect(200);
  return order;
};
const pay = async (id: string) => {
  await amina.call('post', '/v1/payments/start', { orderId: id, phone: '0712345678' }).expect(200);
  await amina.call('post', `/v1/payments/${id}/simulate`, { outcome: 'paid' }).expect(200);
};
const online = () => kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
const accept = async (orderId: string) => {
  await online();
  const { offers } = (await kevin.call('get', '/v1/rider/jobs').expect(200)).body;
  const job = offers.find((j: { drops: { orderId: string }[] }) =>
    j.drops.some((d) => d.orderId === orderId),
  );
  return (await kevin.call('post', `/v1/rider/jobs/${job.id}/accept`).expect(200)).body;
};
const ride = async (orderId: string) => {
  const job = await accept(orderId);
  return (await kevin.call('post', `/v1/rider/jobs/${job.id}/pickup`).expect(200)).body;
};
const ready = (id: string, deliveryMode = 'kiosk_rider') => move(id, { status: 'ready', deliveryMode });
const seen = async (id: string) => (await amina.call('get', `/v1/customer/orders/${id}`).expect(200)).body;

describe('a photo of a delivery', () => {
  it('shows one delivery only, whoever hands it over', async () => {
    const [first, second] = [await started(), await started()];
    await ready(first.id).expect(200);
    await ride(first.id);
    const photo = await sendProof(app, kevin);
    await kevin.call('post', `/v1/rider/drops/${first.id}/photo`, { key: photo }).expect(200);
    await ready(second.id).expect(200);
    await ride(second.id);
    const again = await kevin.call('post', `/v1/rider/drops/${second.id}/photo`, { key: photo }).expect(409);
    expect(again.body.error.code).toBe('PHOTO_USED');
    expect((await seen(second.id)).status).toBe('on_the_way');
    await kevin
      .call('post', `/v1/rider/drops/${second.id}/photo`, { key: await sendProof(app, kevin) })
      .expect(200);

    const own = [await started(), await started()];
    for (const { id } of own) {
      await ready(id, 'own_staff').expect(200);
      await move(id, { status: 'on_the_way' }).expect(200);
    }
    const theirs = await sendProof(app, hassan);
    const both = await Promise.all(
      own.map(({ id }) => move(id, { status: 'delivered', photo: theirs }).then((r) => r.status)),
    );
    expect(both.sort()).toEqual([200, 409]);
  });
});

describe('the shop’s list', () => {
  it('keeps every order that is still open, however many came after it', async () => {
    const old = await place();
    await Order.updateOne({ id: old.id }, { $set: { createdAt: new Date(Date.now() - 86_400_000) } });
    await rows(sql`insert into orders select (jsonb_populate_record(o, jsonb_build_object(
        'id', lpad(to_hex(n), 24, 'a'), 'number', 'K-9' || n, 'client_key', gen_random_uuid(), 'status', 'delivered', 'recipient_link_hash', null, 'created_at', now()))).*
      from orders o, generate_series(1, 120) n where o.id = ${old.id}`);
    const { orders } = (await hassan.call('get', '/v1/business/orders').expect(200)).body;
    expect(orders).toHaveLength(101);
    expect(orders.at(-1)).toMatchObject({ id: old.id, status: 'pending' });
  });
});

describe('stars', () => {
  it('go to the shop and to the rider, once each', async () => {
    const order = await started();
    await ready(order.id).expect(200);
    await ride(order.id);
    await Rider.updateMany({}, { $unset: { rating: 1 } });
    const rate = (body: object) => amina.call('post', `/v1/customer/orders/${order.id}/rating`, body);
    await rate({ rider: 5 }).expect(409);
    await kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin: order.deliveryPin }).expect(200);
    await rate({}).expect(400);
    await rate({ rider: 6 }).expect(400);
    await rate({ rider: 4 }).expect(200);
    await rate({ rider: 1 }).expect(409);
    // As apps from before this send it.
    await rate({ rating: 5 }).expect(200);
    await rate({ rating: 1, rider: 1 }).expect(409);
    expect(await seen(order.id)).toMatchObject({ rating: 5, forRider: { rating: 4 } });
    expect((await kevin.call('get', '/v1/rider/me').expect(200)).body.rating).toBe(4);
    expect(await Rider.findOne({ ratingCount: 1 }).orFail()).toMatchObject({ rating: 4 });
  });

  it('have no rider to go to when the shop brought it', async () => {
    const order = await started();
    await ready(order.id, 'own_staff').expect(200);
    await move(order.id, { status: 'on_the_way' }).expect(200);
    await move(order.id, { status: 'delivered', pin: order.deliveryPin }).expect(200);
    expect((await seen(order.id)).forRider).toBeNull();
    const res = await amina.call('post', `/v1/customer/orders/${order.id}/rating`, { rating: 5, rider: 5 });
    expect(res.body.error.code).toBe('NO_RIDER');
    // Refused as a whole, so the shop's star can still be given.
    expect((await seen(order.id)).rating).toBeNull();
  });
});

describe('a delivery by the shop itself', () => {
  it('can end with nobody there: stock and money go back', async () => {
    const stock = async () => (await Product.findById(samosa.id).orFail()).stock;
    const before = await stock();
    const order = await place({ paymentMethod: 'mpesa' });
    await pay(order.id);
    await move(order.id, { status: 'accepted' }).expect(200);
    await move(order.id, { status: 'preparing' }).expect(200);
    await ready(order.id, 'own_staff').expect(200);
    await move(order.id, { status: 'failed', failReason: 'no_answer' }).expect(409);
    await move(order.id, { status: 'on_the_way' }).expect(200);
    await move(order.id, { status: 'failed', failReason: 'bored' }).expect(400);
    const { body } = await move(order.id, { status: 'failed', failReason: 'no_answer' }).expect(200);
    expect(body).toMatchObject({ status: 'cancelled', reason: 'The shop couldn’t deliver this order' });
    expect(await stock()).toBe(before);
    expect(await Refund.findOne({ orderId: order.id }).orFail()).toMatchObject({
      kind: 'cancelled',
      amount: 725,
      status: 'requested',
    });
    expect(await OrderEvent.findOne({ orderId: order.id, kind: 'not_delivered' }).orFail()).toMatchObject({
      value: 'no_answer',
      byKind: 'business',
    });
    await move(order.id, { status: 'failed', failReason: 'no_answer' }).expect(409);
  });

  it('can’t be used on a KIOSK rider’s delivery, or before a customer had time to come', async () => {
    const riding = await started();
    await ready(riding.id).expect(200);
    await ride(riding.id);
    await move(riding.id, { status: 'failed', failReason: 'refused' }).expect(409);

    const pickup = await started({ fulfilment: 'pickup', addressId: undefined });
    await ready(pickup.id, 'pickup').expect(200);
    const early = await move(pickup.id, { status: 'failed', failReason: 'no_answer' }).expect(409);
    expect(early.body.error.code).toBe('TOO_SOON');
    const { history } = await Order.findById(pickup.id).orFail();
    await Order.updateOne(
      { id: pickup.id },
      { $set: { history: history.map((h) => ({ ...h, at: new Date(h.at.getTime() - 3_700_000) })) } },
    );
    const { body } = await move(pickup.id, { status: 'failed', failReason: 'no_answer' }).expect(200);
    expect(body.reason).toBe('This order wasn’t collected');
  });
});

describe('a rider’s position', () => {
  const at = async () => {
    const { pickup } = await Job.findOne({ status: 'accepted' }).orFail();
    return { lng: pickup.coordinates[0]!, lat: pickup.coordinates[1]! };
  };

  it('says they are at the shop only when it is near, once, and tells the shop', async () => {
    const order = await started();
    await ready(order.id).expect(200);
    const job = await accept(order.id);
    const here = await at();
    const arrive = (body: object) => kevin.call('post', `/v1/rider/jobs/${job.id}/arrived`, body);
    const far = await arrive({ ...here, lat: here.lat + 0.02 }).expect(409);
    expect(far.body.error).toMatchObject({ code: 'NOT_THERE' });
    expect(far.body.error.message).toContain('2.2 km');
    expect((await Job.findById(job.id).orFail()).arrivedAt).toBeUndefined();
    await arrive({ ...here, mocked: true }).expect(409);
    expect((await Job.findById(job.id).orFail()).arrivedAt).toBeUndefined();

    const { body } = await arrive(here).expect(200);
    expect(body.arrivedAt).toBeTruthy();
    expect((await arrive(here).expect(200)).body.arrivedAt).toBe(body.arrivedAt);
    await settled();
    expect(await OrderEvent.count({ orderId: order.id, kind: 'arrived' })).toBe(1);
    await kevin.call('post', `/v1/rider/jobs/${job.id}/pickup`).expect(200);
    await arrive(here).expect(409);
  });

  it('is written down when the phone says it was made up, and never shown or used', async () => {
    const order = await started();
    await ready(order.id).expect(200);
    await accept(order.id);
    const here = await at();
    for (let i = 0; i < 3; i++)
      await kevin.call('post', '/v1/rider/location', { ...here, mocked: true }).expect(200);
    const rider = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    expect(rider.lastLocation).toBeUndefined();
    expect((await Job.findOne({ status: 'accepted' }).orFail()).arrivedAt).toBeUndefined();
    expect(await RiskEvent.find({ accountId: rider.accountId })).toMatchObject([
      { kind: 'gps_fake', orderId: order.id },
    ]);
    // It stops nothing by itself.
    expect((await kevin.call('get', '/v1/rider/me').expect(200)).body.status).toBe('on_delivery');
  });

  it('proves nothing once it is old', async () => {
    const order = await started();
    await ready(order.id).expect(200);
    await ride(order.id);
    await Rider.updateMany(
      { plate: 'KMFA 123B' },
      {
        $set: {
          lastLocation: { type: 'Point', coordinates: [39.9, -4.3] },
          lastSeenAt: new Date(Date.now() - 6 * 60_000),
        },
      },
    );
    await kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin: order.deliveryPin }).expect(200);
    expect(await RiskEvent.count({ kind: 'far_finish' })).toBe(0);
  });
});

describe('Safaricom’s message', () => {
  it('is kept without the payer’s number, which is with the payment already', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await Payment.create({
      orderId: order.id,
      amount: 725,
      phone: '254712345678',
      checkoutRequestId: 'ws_CO_9',
    });
    await handleCallback(deps, {
      Body: {
        stkCallback: {
          MerchantRequestID: 'm',
          CheckoutRequestID: 'ws_CO_9',
          ResultCode: 0,
          ResultDesc: 'ok',
          CallbackMetadata: {
            Item: [
              { Name: 'Amount', Value: 725 },
              { Name: 'MpesaReceiptNumber', Value: 'SGR7XK2P9Q' },
              { Name: 'PhoneNumber', Value: 254712345678 },
            ],
          },
        },
      },
    }).catch(() => undefined);
    const kept = JSON.stringify(
      (await Payment.findOne({ checkoutRequestId: 'ws_CO_9' }).orFail()).rawCallback,
    );
    expect(kept).toContain('SGR7XK2P9Q');
    expect(kept).not.toContain('254712345678');
  });
});

describe('something the shop doesn’t have', () => {
  const ask = (id: string, body: object, who = hassan) =>
    who.call('post', `/v1/business/orders/${id}/shortages`, body);
  const decide = (id: string, shortageId: string, answer: string, who = amina) =>
    who.call('post', `/v1/customer/orders/${id}/shortages/${shortageId}`, { answer });
  /** Something from the same shop, without sizes or extras. */
  const plain = async () => {
    return Product.findOneAndUpdate(
      { businessId: shop.id, id: { $ne: samosa.id } },
      { $set: { price: 100, stock: 50, available: true, variants: [], measurements: [] } },
      {},
    ).orFail();
  };
  const clearing = async () => {
    await settled();
    return balance('order_clearing');
  };

  it('is left out of a cash order: they pay less, the shop and KIOSK get their share of the rest', async () => {
    const order = await started();
    const { body } = await ask(order.id, { line: 0, qty: 1 }).expect(200);
    const [missing] = body.shortages;
    expect(missing).toMatchObject({
      name: 'Beef Samosa ×3',
      qty: 1,
      offLeft: 150,
      status: 'asked',
      offer: null,
    });
    // The bag waits for the customer.
    expect((await ready(order.id).expect(409)).body.error.code).toBe('WAITING_FOR_CUSTOMER');
    expect((await ask(order.id, { line: 0, qty: 1 }).expect(409)).body.error.code).toBe('ALREADY_ASKED');
    // Nobody decides for them, and nobody else can.
    await decide(order.id, missing.id, 'left_out', hassan).expect(403);
    await decide(order.id, missing.id, 'left_out', await signIn(app, '0799000111')).expect(404);
    const after = (await decide(order.id, missing.id, 'left_out').expect(200)).body;
    expect(after).toMatchObject({ total: 725, off: 150, shortages: [{ status: 'left_out' }] });
    await decide(order.id, missing.id, 'cancelled').expect(409);

    await ready(order.id).expect(200);
    const job = await ride(order.id);
    expect(job.drops[0]).toMatchObject({ collectCash: 575, items: 3 });
    await kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin: order.deliveryPin }).expect(200);

    // 10% of the 450 that was sold, and the shop has the other 405.
    expect(await balance('business_payable', { businessId: shop.id })).toBe(405);
    expect(await balance('commission_revenue')).toBe(45);
    expect(await balance('rider_cash')).toBe(575);
    expect(await balance('refunds_payable')).toBe(0);
    expect(await clearing()).toBe(0);
    expect((await kevin.call('get', '/v1/rider/me').expect(200)).body.cashInHand).toBe(575);
    expect((await kevin.call('get', '/v1/rider/earnings').expect(200)).body.cashCollectedWeek).toBe(575);
    // What was ordered and agreed is still there, as it was.
    expect(await Order.findById(order.id).orFail()).toMatchObject({
      total: 725,
      subtotal: 600,
      commission: 60,
    });
    expect(
      (await amina.call('get', `/v1/customer/orders/${order.id}/receipt`).expect(200)).body,
    ).toMatchObject({
      total: 725,
      missing: [{ name: 'Beef Samosa ×3', qty: 1, instead: null, off: 150 }],
      refunds: [],
    });
    // Money back can't be asked for twice.
    const more = await amina.call('post', '/v1/customer/refunds', {
      orderId: order.id,
      amount: 600,
      reason: 'All of it',
    });
    expect(more.body.error.code).toBe('TOO_MUCH');
  });

  it('comes back as a refund that staff send, when it was paid in the app', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await pay(order.id);
    await move(order.id, { status: 'accepted' }).expect(200);
    const { body } = await ask(order.id, { line: 0, qty: 2 }).expect(200);
    await decide(order.id, body.shortages[0].id, 'left_out').expect(200);
    await move(order.id, { status: 'preparing' }).expect(200);
    await ready(order.id).expect(200);
    await ride(order.id);
    await kevin.call('post', `/v1/rider/drops/${order.id}/confirm`, { pin: order.deliveryPin }).expect(200);
    const refund = await Refund.findOne({ orderId: order.id }).orFail();
    expect(refund).toMatchObject({
      kind: 'left_out',
      amount: 300,
      status: 'requested',
      businessPart: 300,
      commissionBack: 30,
    });

    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    const decideIt = (what: object) => boss.post(`/v1/admin/refunds/${refund.id}/decision`, what);
    // It isn't ours to keep, or to make smaller.
    await decideIt({ decision: 'decline', note: 'No thanks' }).expect(409);
    await decideIt({ decision: 'approve', borneBy: 'business', amount: 10, reason: 'Less than that' }).expect(
      400,
    );
    const done = await decideIt({ decision: 'approve', borneBy: 'kiosk', reason: 'It was not in stock' });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await balance('business_payable', { businessId: shop.id })).toBe(270);
    expect(await balance('commission_revenue')).toBe(30);
    expect(await balance('refund_loss')).toBe(0);
    expect(await clearing()).toBe(0);
  });

  it('is replaced only by something that isn’t dearer, from this shop, that needs no choice', async () => {
    const other = await plain();
    const order = await started();
    const offer = (offerId: string) => ask(order.id, { line: 0, qty: 1, offerId });
    await Product.updateOne({ id: other.id }, { $set: { price: 151 } });
    expect((await offer(other.id).expect(409)).body.error.code).toBe('TOO_DEAR');
    await Product.updateOne({ id: other.id }, { $set: { price: 100, 'flags.ageRestricted': true } });
    expect((await offer(other.id).expect(409)).body.error.code).toBe('CANT_OFFER');
    await Product.updateOne({ id: other.id }, { $set: { 'flags.ageRestricted': false } });
    const foreign = await Product.findOne({ businessId: { $ne: shop.id } }).orFail();
    expect((await offer(foreign.id).expect(409)).body.error.code).toBe('NOT_ON_SALE');

    const { body } = await offer(other.id).expect(200);
    expect(body.shortages[0]).toMatchObject({ offer: { name: other.name, price: 100 }, offSwapped: 50 });
    // A price changed since doesn't change what was offered.
    await Product.updateOne({ id: other.id }, { $set: { price: 500 } });
    await decide(order.id, body.shortages[0].id, 'swapped').expect(200);
    expect((await Product.findById(other.id).orFail()).stock).toBe(49);
    expect(await seen(order.id)).toMatchObject({ total: 725, off: 50 });

    // Stopped after all: the other thing goes back, and what was never there doesn't.
    const samosas = (await Product.findById(samosa.id).orFail()).stock;
    await move(order.id, { status: 'cancelled', reason: 'We have to close' }).expect(200);
    expect((await Product.findById(other.id).orFail()).stock).toBe(50);
    expect((await Product.findById(samosa.id).orFail()).stock).toBe(samosas + 3);
  });

  it('can replace everything, but then can’t be left out', async () => {
    const other = await plain();
    const order = await started();
    const { body } = await ask(order.id, { line: 0, qty: 4, offerId: other.id }).expect(200);
    const refused = await decide(order.id, body.shortages[0].id, 'left_out').expect(409);
    expect(refused.body.error.code).toBe('NOTHING_LEFT');
    expect((await decide(order.id, body.shortages[0].id, 'swapped').expect(200)).body.off).toBe(200);
  });

  it('lets the customer cancel after the shop accepted, and gets all their money back', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await pay(order.id);
    await move(order.id, { status: 'accepted' }).expect(200);
    await amina.call('post', `/v1/customer/orders/${order.id}/cancel`).expect(409);
    const { body } = await ask(order.id, { line: 0, qty: 1 }).expect(200);
    const after = await decide(order.id, body.shortages[0].id, 'cancelled').expect(200);
    expect(after.body).toMatchObject({ status: 'cancelled', off: 0 });
    expect(await Refund.findOne({ orderId: order.id }).orFail()).toMatchObject({
      kind: 'cancelled',
      amount: 725,
    });
  });

  it('can be taken back, but not asked for everything, too late, or by another shop', async () => {
    const order = await started();
    expect((await ask(order.id, { line: 0, qty: 4 }).expect(409)).body.error.code).toBe('NOTHING_LEFT');
    await ask(order.id, { line: 0, qty: 5 }).expect(400);
    await ask(order.id, { line: 7, qty: 1 }).expect(400);
    await ask(order.id, { line: 0, qty: 1 }, await signIn(app, '0722000001')).expect(404);
    const { body } = await ask(order.id, { line: 0, qty: 1 }).expect(200);
    const path = `/v1/business/orders/${order.id}/shortages/${body.shortages[0].id}/withdraw`;
    expect((await hassan.call('post', path).expect(200)).body.shortages).toEqual([]);
    await hassan.call('post', path).expect(409);
    await decide(order.id, body.shortages[0].id, 'left_out').expect(409);
    await ready(order.id).expect(200);
    await ask(order.id, { line: 0, qty: 1 }).expect(409);
  });

  it('can’t be rewritten, and one decision wins', async () => {
    const order = await started();
    const { body } = await ask(order.id, { line: 0, qty: 1 }).expect(200);
    const { id } = body.shortages[0];
    const both = await Promise.all(
      ['left_out', 'cancelled'].map((a) => decide(order.id, id, a).then((r) => r.status)),
    );
    expect(both.sort()).toEqual([200, 409]);
    const reason = async (work: Promise<unknown>) =>
      work.then(
        () => 'changed',
        (err: Error & { cause?: Error }) => String(err.cause?.message ?? err.message),
      );
    expect(await reason(rows(sql`update shortages set qty = 2`))).toMatch(/can't be changed/);
    expect(await reason(rows(sql`delete from shortages`))).not.toBe('changed');
    expect(await Shortage.count({})).toBe(1);
  });

  it('gives KIOSK its code back for goods that were never sent', async () => {
    await Promotion.create({
      name: 'Half off',
      code: 'NUSU',
      type: 'percent',
      value: 50,
      startsAt: new Date(0),
      endsAt: new Date('2030-01-01'),
    });
    const order = await started({ code: 'NUSU' });
    expect(order.total).toBe(425);
    const { body } = await ask(order.id, { line: 0, qty: 2 }).expect(200);
    // They paid half for each, so half of each comes back.
    expect(body.shortages[0].offLeft).toBe(150);
    await decide(order.id, body.shortages[0].id, 'left_out').expect(200);
    await ready(order.id, 'own_staff').expect(200);
    await move(order.id, { status: 'on_the_way' }).expect(200);
    await move(order.id, { status: 'delivered', pin: order.deliveryPin }).expect(200);
    // Two sold for 300 less 10%, and its own delivery for 110, less the 275 in cash it took at the door.
    expect(await balance('business_payable', { businessId: shop.id })).toBe(270 + 110 - 275);
    expect(await balance('promotion_cost')).toBe(150);
    expect(await balance('commission_revenue')).toBe(30);
    expect(await balance('refunds_payable')).toBe(0);
    expect(await clearing()).toBe(0);
  });
});
