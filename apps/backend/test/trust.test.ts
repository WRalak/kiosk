import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { sweepExpired, type DocOf } from '../src/database/model';
import { rows } from '../src/db';
import { AdminUser, Approval, AuditLog } from '../src/models/admin';
import { Case, TicketEvent } from '../src/models/care';
import { Address } from '../src/models/commerce';
import { LocationPing } from '../src/models/delivery';
import { ConfigVersion } from '../src/models/finance';
import { Account, SignInEvent } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Payment, Refund, Ticket, TicketFile } from '../src/models/payments';
import { RiskEvent } from '../src/models/recipients';
import { OrderEvent, PriceChange, RiskAssessment } from '../src/models/trust';
import { seed } from '../src/seed';
import { configAt } from '../src/services/config';
import { assess, isNews, pointsFor, scoreOf } from '../src/services/risk';
import { markOf } from '../src/services/sign-in-guard';
import { moveRider } from '../src/services/tracking';
import {
  createAdmin,
  createOrder,
  payFor,
  sendPhoto,
  settled,
  signIn,
  testDeps,
  type Client,
  type TestDeps,
} from './helpers';

const folder = join(tmpdir(), `kiosk-trust-${randomUUID()}`);
const SECRET = 'callback-secret-callback-secret-1234';
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client, hassan: Client, kevin: Client;
let shop: DocOf<typeof Business>;
let addressId: string;
const answers = new Map<string, string>();

beforeEach(async () => {
  answers.clear();
  deps = testDeps({ UPLOAD_DIR: folder, MPESA_CALLBACK_SECRET: SECRET });
  let n = 0;
  Object.assign(deps, {
    mpesa: {
      push: vi.fn(async () => ({ checkoutRequestId: `ws_${++n}`, merchantRequestId: `m${n}` })),
      pay: vi.fn(async () => ({ conversationId: `AG_${++n}` })),
      query: vi.fn(async (id: string) => ({ state: answers.get(id) ?? 'pending' })),
    },
  });
  app = createApp(deps);
  await seed(deps.vault);
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  addressId = (await Address.findOne().orFail()).id;
  [amina, hassan, kevin] = await Promise.all([
    signIn(app, '0712345678'),
    signIn(app, '0722000002'),
    signIn(app, '0798551220'),
  ]);
  return () => rm(folder, { recursive: true, force: true });
});

const me = () => Account.findOne({ phone: '254712345678' }).orFail();
/** The seed has its own staff, so these have names of their own. */
const staff = (role: string, who = role) => createAdmin(deps, role, `${who}.t`);
const admin = async (role: string, who?: string) => (await staff(role, who)).signIn(app);
const place = async (extra: object = {}): Promise<{ id: string; deliveryPin: string; number: string }> => {
  const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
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
  return res.body;
};
const move = (id: string, body: object) => hassan.call('post', `/v1/business/orders/${id}/status`, body);
/** Takes a new order to "on the way" with Kevin, with his phone at the shop when he collects. */
const ride = async (extra: object = {}) => {
  const order = await place(extra);
  await move(order.id, { status: 'accepted' }).expect(200);
  await move(order.id, { status: 'preparing' }).expect(200);
  await move(order.id, { status: 'ready', deliveryMode: 'kiosk_rider' }).expect(200);
  await kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
  const { offers } = (await kevin.call('get', '/v1/rider/jobs').expect(200)).body;
  await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/accept`).expect(200);
  await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/pickup`).expect(200);
  return { order, jobId: offers[0].id as string };
};
const confirm = (id: string, body: object, who = kevin) =>
  who.call('post', `/v1/rider/drops/${id}/confirm`, body);
const wrongPin = (pin: string) => String((Number(pin) + 1) % 10_000).padStart(4, '0');
const delivered = async () => {
  const { order } = await ride();
  await confirm(order.id, { pin: order.deliveryPin }).expect(200);
  return order;
};
const dispute = (who: Client, body: object) =>
  who.call('post', '/v1/me/disputes', { message: 'It never came to my door at all.', ...body });
const say = (text = 'We checked the PIN and where the rider was, and we agree.') => text;
const events = async (orderId: string) =>
  (await OrderEvent.find({ orderId }).sort({ at: 1, seq: 1 })).map((e) => [
    e.kind,
    e.value ?? null,
    e.byKind,
  ]);
/** Says no inside the database, whatever the program asked. */
const refused = (work: Promise<unknown>, text: RegExp) => expect(work).rejects.toThrow(text);

describe('payments', () => {
  const callback = (id: string, secret = SECRET) =>
    request(app)
      .post(`/v1/payments/mpesa/callback/${secret}`)
      .send({
        Body: {
          stkCallback: {
            MerchantRequestID: 'm1',
            CheckoutRequestID: id,
            ResultCode: 0,
            CallbackMetadata: { Item: [{ Name: 'MpesaReceiptNumber', Value: 'TLK4H7XQ2M' }] },
          },
        },
      });
  const start = async () => {
    const { id } = await place({ paymentMethod: 'mpesa' });
    await amina.call('post', '/v1/payments/start', { orderId: id }).expect(200);
    return id;
  };

  it('does not believe a callback that says a payment worked', async () => {
    const id = await start();
    await callback('ws_1', 'a-guess-at-the-secret-part-of-the-url');
    await callback('ws_1');
    await callback('ws_somebody_elses');
    await settled();
    expect((await Order.findById(id).orFail()).paymentStatus).toBe('processing');
    expect(await Payment.count({ status: 'confirmed' })).toBe(0);
  });

  it('counts a payment once, however often it is announced', async () => {
    const id = await start();
    answers.set('ws_1', 'confirmed');
    await Promise.all([callback('ws_1'), callback('ws_1'), callback('ws_1')]);
    await settled();
    await callback('ws_1');
    await settled();
    expect((await Order.findById(id).orFail()).paymentStatus).toBe('paid');
    expect((await events(id)).filter(([kind, value]) => kind === 'payment' && value === 'paid')).toHaveLength(
      1,
    );
    const [booked] = await rows<{ n: number }>(
      sql`select count(*) as n from ledger_entries where order_id = ${id} and credit = 'customer_deposits'`,
    );
    expect(booked!.n).toBe(1);
    expect(await Refund.count()).toBe(0);
  });

  it('can’t be told by the app that an order is paid', async () => {
    const { id } = await place({ paymentMethod: 'mpesa' });
    for (const body of [
      { orderId: id, paymentStatus: 'paid' },
      { orderId: id, amount: 1 },
      { orderId: id, receipt: 'TLK4H7XQ2M' },
    ])
      await amina.call('post', '/v1/payments/start', body).expect(400);
    // Nor by the program itself: the database wants to see the payment.
    await refused(
      Order.updateOne({ id }, { $set: { paymentStatus: 'paid' } }),
      /No confirmed payment says this order is paid/,
    );
  });

  it('never changes a payment once it is confirmed', async () => {
    const { id } = await place({ paymentMethod: 'mpesa' });
    const payment = await payFor(id, { mpesaReceipt: 'TLK4H7XQ2M' });
    for (const $set of [
      { amount: 1 },
      { status: 'failed' as const },
      { mpesaReceipt: 'XXXXXXXXXX' },
      { orderId: (await place()).id },
    ])
      await refused(Payment.updateOne({ id: payment.id }, { $set }), /confirmed payment can't be changed/);
    await refused(rows(sql`update payments set amount = 1 where id = ${payment.id}`), /can't be changed/);
    await refused(Payment.deleteOne({ id: payment.id }), /./);
  });
});

describe('an order', () => {
  it('keeps what it cost, whoever asks', async () => {
    const { id, number } = await place();
    for (const $set of [
      { total: 10, subtotal: 10 },
      { commission: 0 },
      { customerId: (await Account.findOne({ phone: '254722000002' }).orFail()).id },
    ])
      await refused(Order.updateOne({ id }, { $set }), /can't be changed/);
    await refused(
      rows(sql`update orders set items = jsonb_set(items, '{0,unitPrice}', '1') where id = ${id}`),
      /What was ordered can't be changed/,
    );
    await refused(Order.deleteOne({ id }), /./);
    // Nor can the shop send another price with an update.
    await move(id, { status: 'accepted', total: 5000 }).expect(400);
    // And the app can't send its own.
    const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
    const mine = await place({ items: [{ productId: samosa.id, qty: 4, unitPrice: 1 }] });
    expect((await Order.findById(mine.id).orFail()).items).toMatchObject([{ unitPrice: samosa.price }]);
    await move(id, { status: 'rejected', reason: 'Out of stock' }).expect(200);
    await refused(Order.updateOne({ id }, { $set: { status: 'accepted' } }), /can't be opened again/);
    expect(number).toMatch(/^K-/);
  });

  it('writes down every step, who made it, and how far the rider was', async () => {
    const { order, jobId } = await ride();
    await confirm(order.id, { pin: wrongPin(order.deliveryPin) }).expect(400);
    const home = (await Address.findById(addressId).orFail()).location!.coordinates;
    const rider = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    await Rider.updateOne(
      { id: rider.id },
      { $set: { lastLocation: { type: 'Point', coordinates: home }, lastSeenAt: new Date() } },
    );
    await confirm(order.id, { pin: order.deliveryPin }).expect(200);
    expect(await events(order.id)).toEqual([
      ['status', 'pending', 'customer'],
      ['status', 'accepted', 'business'],
      ['status', 'preparing', 'business'],
      ['status', 'ready', 'business'],
      ['status', 'rider_assigned', 'rider'],
      ['status', 'picked_up', 'rider'],
      ['status', 'on_the_way', 'rider'],
      ['collected', null, 'rider'],
      ['pin_wrong', null, 'rider'],
      ['pin_right', null, 'rider'],
      ['handed_over', null, 'rider'],
      ['status', 'delivered', 'rider'],
      ['payment', 'paid', 'rider'],
    ]);
    const handed = await OrderEvent.findOne({ orderId: order.id, kind: 'handed_over' }).orFail();
    expect(handed).toMatchObject({ metres: 0, by: rider.accountId });
    // The PIN itself, right or wrong, is nowhere in it.
    const [{ all }] = (await rows<{ all: string }>(
      sql`select string_agg(e::text, ' ') as all from order_events e where order_id = ${order.id} and kind like 'pin%'`,
    )) as [{ all: string }];
    expect(all).not.toMatch(new RegExp(`,"?(${order.deliveryPin}|${wrongPin(order.deliveryPin)})"?,`));
    expect(jobId).toBeTruthy();
    // Nobody can tidy it up afterwards, not even with the database open in front of them.
    await refused(
      rows(sql`update order_events set by_kind = 'system' where order_id = ${order.id}`),
      /only be added to/,
    );
    await refused(rows(sql`delete from order_events where order_id = ${order.id}`), /only be added to/);
  });

  it('gives a receipt that says paid only when it is', async () => {
    const first = await place({ paymentMethod: 'mpesa' });
    const see = (id: string, who = amina) => who.call('get', `/v1/customer/orders/${id}/receipt`);
    expect((await see(first.id).expect(200)).body.paid).toEqual({
      method: 'mpesa',
      status: 'not_paid',
      receipt: null,
      at: null,
    });
    await payFor(first.id, { mpesaReceipt: 'TLK4H7XQ2M' });
    const { body } = await see(first.id).expect(200);
    expect(body).toMatchObject({
      paid: { status: 'paid', receipt: 'TLK4H7XQ2M' },
      business: { name: shop.name },
    });
    expect(body.subtotal + body.deliveryFee + body.serviceFee - body.discount - body.credit).toBe(body.total);
    await see(first.id, await signIn(app, '0799111222')).expect(404);
  });
});

describe('a delivery', () => {
  it('can’t be finished by guessing, by another rider, or by nobody at the door', async () => {
    const { order } = await ride();
    for (const pin of [undefined, '', '12', '12345', 'abcd', null])
      await confirm(order.id, { pin }).expect(400);
    await confirm(order.id, { pin: order.deliveryPin }, amina).expect(403);
    await confirm(order.id, { pin: order.deliveryPin }, hassan).expect(403);
    await confirm(order.id, { photo: 'proof/000000000000000000000000/not-a-real-file.jpg' }).expect(400);
    // The shop can't say that a KIOSK rider delivered it.
    await move(order.id, { status: 'delivered', pin: order.deliveryPin }).expect(409);
    for (let i = 0; i < 5; i++) await confirm(order.id, { pin: wrongPin(order.deliveryPin) }).expect(400);
    await confirm(order.id, { pin: order.deliveryPin }).expect(429);
    expect((await Order.findById(order.id).orFail()).status).toBe('on_the_way');
    expect(await OrderEvent.count({ orderId: order.id, kind: 'pin_wrong' })).toBe(5);
  });

  it('notices a hand-over far from the door, and a phone that jumps', async () => {
    const { order } = await ride();
    const rider = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    const home = (await Address.findById(addressId).orFail()).location!.coordinates as [number, number];
    /** Twenty seconds later, he is here. */
    const going = async (lng: number, lat: number) => {
      const before = new Date(Date.now() - 20_000);
      await LocationPing.updateMany({}, { $set: { at: before } });
      await Rider.updateOne({ id: rider.id }, { $set: { lastSeenAt: before } });
      await moveRider(deps, rider.id, { lng, lat });
    };
    await going(home[0], home[1] + 0.02);
    // Eleven kilometres in twenty seconds.
    await going(home[0], home[1] + 0.12);
    await going(home[0], home[1] + 0.02);
    // One sign for the whole stretch.
    expect(await RiskEvent.count({ kind: 'gps_jump', accountId: rider.accountId })).toBe(1);
    await confirm(order.id, { pin: order.deliveryPin }).expect(200);
    const far = await RiskEvent.findOne({ kind: 'far_finish' }).orFail();
    expect(far).toMatchObject({ accountId: rider.accountId, orderId: order.id });
    expect(far.detail).toMatch(/m from the address, with the customer’s PIN/);
    // It is only written down. He was paid, and can take the next job.
    expect((await kevin.call('get', '/v1/rider/me').expect(200)).body).toMatchObject({
      status: 'online',
      earnedToday: 110,
    });
  });
});

describe('a dispute', () => {
  it('goes from the customer to both sides, a decision, a refund someone else decides, and the outcome', async () => {
    const order = await delivered();
    const photo = await sendPhoto(app, amina, 'evidence');
    const { body: list } = await amina.call('get', '/v1/me/disputes/orders').expect(200);
    expect(list.orders).toMatchObject([{ id: order.id, with: shop.name }]);
    expect(list.categories).toContain('not_received');
    expect(list.categories).not.toContain('payout');
    const made = await dispute(amina, { category: 'not_received', orderId: order.id, files: [photo] }).expect(
      201,
    );
    await dispute(amina, { category: 'not_received', orderId: order.id }).expect(409);
    const id = made.body.id as string;
    expect((await amina.call('get', `/v1/me/disputes/${id}`).expect(200)).body).toMatchObject({
      reference: expect.stringMatching(/^KD-[2-9A-Z]{8}$/),
      status: 'sent',
      order: { number: order.number },
      files: [{ url: expect.stringContaining('signature=') }],
      canWrite: true,
    });
    // Nobody else can read it.
    await hassan.call('get', `/v1/me/disputes/${id}`).expect(404);

    const support = await admin('support');
    const { body: seen } = await support.get(`/v1/admin/disputes/${id}/evidence`).expect(200);
    expect(seen.facts).toContainEqual({
      text: expect.stringMatching(/own PIN was entered/),
      supports: 'rider',
    });
    expect(seen.order.events.map((e: { value: string }) => e.value)).toContain('delivered');
    expect(seen.order.messages).toMatchObject([{ from: 'The customer', to: 'KIOSK' }]);
    expect(JSON.stringify(seen)).not.toContain(order.deliveryPin);
    expect(JSON.stringify(seen)).not.toMatch(/2547\d{8}|deliveryPinHash/);
    const file = seen.files[0].id;
    await support.post(`/v1/admin/disputes/${id}/files/${file}`).expect(200);
    expect(await AuditLog.count({ action: 'Viewed evidence in a dispute', sensitive: true })).toBe(1);

    // The rider is asked, and answers in his own app.
    await support
      .post(`/v1/admin/disputes/${id}/ask`, {
        who: 'rider',
        text: 'The customer says it never came. What happened?',
      })
      .expect(201);
    await settled();
    const { problems } = (await kevin.call('get', '/v1/me/disputes').expect(200)).body;
    expect(problems).toMatchObject([{ kind: 'asked', status: 'waiting' }]);
    expect(JSON.stringify(problems)).not.toMatch(/Amina/);
    await kevin
      .call('post', `/v1/me/disputes/${problems[0].id}/messages`, {
        message: 'I gave it to her at the gate.',
      })
      .expect(200);
    await kevin.call('post', `/v1/me/disputes/${problems[0].id}/withdraw`).expect(403);
    expect((await support.get(`/v1/admin/disputes/${id}/evidence`)).body.sides).toMatchObject([
      { role: 'rider', answered: true },
    ]);

    // It can't be closed without a decision, and support can't pay it back alone.
    await support.post(`/v1/admin/disputes/${id}`, { action: 'resolve', text: 'Done with it' }).expect(409);
    await support
      .post(`/v1/admin/disputes/${id}/decide`, {
        decision: 'upheld',
        atFault: 'rider',
        text: say(),
        refund: 100,
      })
      .expect(200);
    await support
      .post(`/v1/admin/disputes/${id}/decide`, { decision: 'not_upheld', atFault: 'nobody', text: say() })
      .expect(409);
    const refund = await Refund.findOne().orFail();
    expect(refund).toMatchObject({ amount: 100, status: 'requested', orderId: order.id });
    await support
      .post(`/v1/admin/refunds/${refund.id}/decision`, {
        decision: 'approve',
        borneBy: 'kiosk',
        reason: 'Agreed',
      })
      .expect(403);
    await settled();
    const { body: told } = await amina.call('get', `/v1/me/disputes/${id}`).expect(200);
    expect(told).toMatchObject({
      status: 'decided',
      decision: 'upheld',
      outcome: say(),
      canWrite: false,
      refunds: [{ amount: 100, status: 'requested' }],
      appealUntil: null,
    });
    expect((await kevin.call('get', `/v1/me/disputes/${problems[0].id}`)).body).toMatchObject({
      decision: 'not_upheld',
      refunds: [],
      appealUntil: expect.any(String),
    });
    expect(
      await AuditLog.findOne({ action: 'Decided a dispute', subjectKind: 'ticket', subjectId: id }).orFail(),
    ).toMatchObject({ reason: say(), after: { decision: 'upheld', atFault: 'rider', refund: 100 } });
  });

  it('is only about their own order, in the role they are using, and in time', async () => {
    const order = await delivered();
    const stranger = await signIn(app, '0799111222');
    await dispute(stranger, { category: 'damaged', orderId: order.id }).expect(404);
    await dispute(amina, { category: 'damaged' }).expect(400);
    await dispute(amina, { category: 'payout' }).expect(400);
    await dispute(hassan, { category: 'not_received', orderId: order.id }).expect(400);
    await dispute(hassan, { category: 'false_claim', orderId: order.id }).expect(201);
    await dispute(kevin, { category: 'customer_conduct', orderId: order.id }).expect(201);
    const other = await createOrder(
      (await Business.findOne({ id: { $ne: shop.id } }).orFail()).id,
      (await me()).id,
    );
    await dispute(hassan, { category: 'false_claim', orderId: other.id }).expect(404);
    await dispute(amina, { category: 'not_received', orderId: other.id }).expect(409);
    // Files have to be their own, sent as evidence.
    const [theirs, proof] = [await sendPhoto(app, kevin, 'evidence'), await sendPhoto(app, kevin, 'proof')];
    for (const files of [[theirs], [proof], ['evidence/x.jpg']])
      await dispute(amina, { category: 'damaged', orderId: order.id, files }).expect(400);
    expect(await Ticket.count({ accountId: (await me()).id })).toBe(0);
    const late = (await Order.findById(order.id).orFail()).history.map((h) => ({
      ...h,
      at: new Date(Date.now() - 31 * 86_400_000),
    }));
    await Order.updateOne({ id: order.id }, { $set: { history: late } });
    expect(
      (await dispute(amina, { category: 'damaged', orderId: order.id }).expect(409)).body.error.code,
    ).toBe('TOO_LATE');
    // The old way in checks whose order it is too.
    await stranger
      .call('post', '/v1/me/support', { message: 'Tell me about this', orderId: order.id })
      .expect(404);
  });

  it('keeps evidence as it was sent', async () => {
    const order = await delivered();
    const files = [await sendPhoto(app, amina, 'evidence')];
    const { body } = await dispute(amina, { category: 'damaged', orderId: order.id, files }).expect(201);
    const file = await TicketFile.findOne({ ticketId: body.id }).orFail();
    await refused(rows(sql`update ticket_files set file_key = 'x' where id = ${file.id}`), /./);
    await refused(rows(sql`delete from ticket_files`), /./);
    await refused(Ticket.deleteOne({ id: body.id }), /./);
    await refused(Ticket.updateOne({ id: body.id }, { $set: { status: 'resolved' } }), /tickets_decided/);
  });

  it('keeps where the rider went for as long as it is open, and shows it only to those who may see', async () => {
    const { order } = await ride();
    const rider = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    const home = (await Address.findById(addressId).orFail()).location!.coordinates;
    await moveRider(deps, rider.id, { lng: home[0]!, lat: home[1]! });
    await confirm(order.id, { pin: order.deliveryPin }).expect(200);
    const { id } = (await dispute(amina, { category: 'not_received', orderId: order.id }).expect(201)).body;
    await LocationPing.updateMany({}, { $set: { at: new Date(Date.now() - 40 * 86_400_000) } });
    await sweepExpired();
    expect(await LocationPing.count()).toBe(1);
    const [boss, finance] = [await admin('super_admin'), await admin('finance')];
    const trail = (await boss.post(`/v1/admin/disputes/${id}/trail`).expect(200)).body;
    expect(trail.points).toMatchObject([{ lng: home[0], lat: home[1] }]);
    expect(await AuditLog.count({ action: 'Viewed where a rider went', sensitive: true })).toBe(1);
    expect((await finance.get(`/v1/admin/disputes/${id}/evidence`)).body.order.trail).toBe('hidden');
    await finance.post(`/v1/admin/disputes/${id}/trail`).expect(403);
    await amina.call('post', `/v1/me/disputes/${id}/withdraw`).expect(200);
    await sweepExpired();
    expect(await LocationPing.count()).toBe(0);
  });
});

describe('an appeal', () => {
  it('goes to somebody else, once', async () => {
    const order = await delivered();
    const { id } = (await dispute(amina, { category: 'missing_items', orderId: order.id }).expect(201)).body;
    const [first, second] = [await admin('support', 'first'), await admin('support', 'second')];
    const no = {
      decision: 'not_upheld',
      atFault: 'nobody',
      text: say('The photo shows every item in the bag.'),
    };
    await first.post(`/v1/admin/disputes/${id}/decide`, no).expect(200);
    const ask = () =>
      amina.call('post', `/v1/me/disputes/${id}/appeal`, {
        message: 'The photo is of another bag, look again.',
      });
    const { body } = await ask().expect(201);
    await ask().expect(409);
    const denied = await first
      .post(`/v1/admin/disputes/${body.id}/decide`, { ...no, decision: 'upheld' })
      .expect(403);
    expect(denied.body.error.message).toMatch(/someone else/);
    expect(await AuditLog.count({ action: /appeal against their own decision/, outcome: 'denied' })).toBe(1);
    await refused(
      rows(
        sql`update tickets set decided_by = made_by, decision = 'not_upheld', status = 'resolved' where id = ${body.id}`,
      ),
      /tickets_second_look/,
    );
    await second
      .post(`/v1/admin/disputes/${body.id}/decide`, { decision: 'upheld', atFault: 'business', text: say() })
      .expect(200);
    expect((await amina.call('get', `/v1/me/disputes/${body.id}`)).body).toMatchObject({
      kind: 'appeal',
      decision: 'upheld',
      appealUntil: null,
    });
  });

  it('is open to somebody who has been stopped, and says no more than they need', async () => {
    const safety = await admin('support', 'safety');
    const boss = await admin('super_admin');
    const { id } = await me();
    await boss
      .post(`/v1/admin/customers/${id}/limits`, { limits: ['everything'], reason: 'Several false claims' })
      .expect(200);
    amina = await signIn(app, '0712345678').catch(() => amina);
    const { body } = await amina.call('get', '/v1/me/standing');
    expect(body).toMatchObject({
      limits: { what: ['everything'], reason: 'Several false claims' },
      canAppeal: { limits: true, suspension: false },
    });
    // Nothing else is open to them.
    await amina.call('get', '/v1/customer/orders').expect(403);
    await dispute(amina, { category: 'other' }).expect(403);
    const appealed = await amina
      .call('post', '/v1/me/appeals', { about: 'limits', message: 'It was my brother who used my phone.' })
      .expect(201);
    await amina
      .call('post', '/v1/me/appeals', { about: 'limits', message: 'It was my brother who used my phone.' })
      .expect(409);
    await sendPhoto(app, amina, 'evidence');
    await amina
      .call('post', '/v1/uploads', { purpose: 'product', contentType: 'image/jpeg', size: 9 })
      .expect(403);
    const yes = {
      decision: 'upheld',
      atFault: 'kiosk',
      text: say('You were right, and we have put it right.'),
    };
    const path = `/v1/admin/disputes/${appealed.body.id}/decide`;
    // The one who stopped them can't, and nobody can say yes while they are still stopped.
    await boss.post(path, yes).expect(403);
    await safety.post(path, yes).expect(403);
    const other = await admin('super_admin', 'other');
    expect((await other.post(path, yes).expect(409)).body.error.code).toBe('STILL_HELD');
    await other
      .post(`/v1/admin/customers/${id}/limits`, { limits: [], reason: 'It was a mistake' })
      .expect(200);
    await other.post(path, yes).expect(200);
    await amina.call('get', '/v1/customer/orders').expect(200);
    // Stopped, asked and let go are all in the history, with who and why.
    expect(await AuditLog.count({ subjectKind: 'customer', subjectId: id, reason: { $exists: true } })).toBe(
      2,
    );
  });

  it('lets a paused rider ask why', async () => {
    const boss = await admin('super_admin');
    const rider = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    await boss
      .post(`/v1/admin/riders/${rider.id}/suspend`, { suspended: true, reason: 'Papers need another look' })
      .expect(200);
    expect((await kevin.call('get', '/v1/me/standing').expect(200)).body).toMatchObject({
      limits: null,
      suspension: { reason: 'Papers need another look', closed: false },
      canAppeal: { suspension: true },
    });
    await kevin
      .call('post', '/v1/me/appeals', { about: 'suspension', message: 'All my papers are in date.' })
      .expect(201);
    expect(await Ticket.findOne({ kind: 'appeal' }).orFail()).toMatchObject({
      role: 'rider',
      madeBy: (await AdminUser.findOne({ email: /super_admin.t/ }).orFail()).id,
    });
    await amina
      .call('post', '/v1/me/appeals', { about: 'suspension', message: 'Not me at all, honestly.' })
      .expect(409);
  });
});

describe('refunds', () => {
  const asked = async (amount: number) => {
    const order = await createOrder(shop.id, (await me()).id, {
      subtotal: 90_000,
      total: 90_060,
      paymentMethod: 'mpesa',
      review: true,
    });
    await payFor(order.id, { simulated: true });
    await Order.updateOne({ id: order.id }, { $set: { status: 'delivered', deliveredAt: new Date() } });
    return Refund.create({ orderId: order.id, amount, reason: 'Nothing was in the bag' });
  };
  const approve = { decision: 'approve', borneBy: 'kiosk', reason: 'Clear from the photo' };

  it('stop at each role’s limit, for the first person and the second', async () => {
    const [ops, finance, finance2, boss] = [
      await admin('operations'),
      await admin('finance'),
      await admin('finance', 'finance2'),
      await admin('super_admin'),
    ];
    const { id } = await asked(20_000);
    const path = `/v1/admin/refunds/${id}/decision`;
    for (const who of [amina, hassan, kevin])
      await request(app).post(path).set('Authorization', `Bearer ${who.token}`).send(approve).expect(401);
    await (await admin('verification')).post(path, approve).expect(403);
    expect((await ops.post(path, approve).expect(403)).body.error.message).toMatch(/up to KSh 5,000/);
    expect(await AuditLog.count({ outcome: 'denied', action: /above their limit/ })).toBe(1);
    // Within finance's limit, but large enough to need two.
    await finance.post(path, approve).expect(200);
    const waiting = await Approval.findOne({ kind: 'refund' }).orFail();
    const agree = { approve: true, note: 'Checked the photo too' };
    await finance.post(`/v1/admin/requests/${waiting.id}`, agree).expect(403);
    await ops.post(`/v1/admin/requests/${waiting.id}`, agree).expect(403);
    expect((await Refund.findById(id).orFail()).status).toBe('requested');
    await finance2.post(`/v1/admin/requests/${waiting.id}`, agree).expect(200);
    expect((await Refund.findById(id).orFail()).status).not.toBe('requested');
    // Above finance's own limit only a super admin may start.
    const big = await asked(60_000);
    await finance.post(`/v1/admin/refunds/${big.id}/decision`, approve).expect(403);
    await boss.post(`/v1/admin/refunds/${big.id}/decision`, approve).expect(200);
    expect(await Approval.count({ kind: 'refund', status: 'waiting' })).toBe(1);
  });

  it('can’t be rewritten once decided, or decided by whoever asked', async () => {
    const { user: someone } = await staff('finance');
    const refund = await asked(500);
    await refused(Refund.updateOne({ id: refund.id }, { $set: { reason: 'Another' } }), /can't be changed/);
    await Refund.updateOne({ id: refund.id }, { $set: { status: 'declined', decidedBy: someone.id } });
    for (const $set of [{ status: 'approved' as const }, { status: 'requested' as const }, { amount: 1 }])
      await refused(Refund.updateOne({ id: refund.id }, { $set }), /can't be changed/);
    const own = await Refund.create({
      orderId: refund.orderId,
      amount: 5,
      reason: 'Mine',
      askedBy: someone.id,
    });
    await refused(
      Refund.updateOne({ id: own.id }, { $set: { status: 'approved', decidedBy: someone.id } }),
      /Whoever asks for a refund can't decide it/,
    );
  });
});

describe('the prices of a shop', () => {
  it('are written down every time one changes', async () => {
    const product = (await hassan.call('get', '/v1/business/products').expect(200)).body.products.find(
      (p: { name: string }) => p.name === 'Beef Biryani',
    );
    const save = (price: number) =>
      hassan.call('put', `/v1/business/products/${product.id}`, {
        name: product.name,
        section: product.section,
        price,
        images: product.images,
      });
    const res = await save(product.price * 2);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await save(product.price * 2).expect(200);
    const { body } = await hassan.call('get', `/v1/business/products/${product.id}/prices`).expect(200);
    expect(body.changes.filter((c: { what: string }) => c.what === 'Price')).toMatchObject([
      { before: product.price, after: product.price * 2, jump: true, by: expect.any(String) },
    ]);
    await refused(rows(sql`delete from price_changes`), /./);
    await (await admin('operations')).get(`/v1/admin/businesses/${shop.id}/prices`).expect(200);
    await amina.call('get', `/v1/business/products/${product.id}/prices`).expect(403);
    expect(await PriceChange.count({ jump: true })).toBe(1);
  });
});

describe('warning signs', () => {
  const failing = async (n: number, customerId: string) => {
    for (let i = 0; i < n; i++)
      await createOrder(shop.id, customerId, { status: 'cancelled', failReason: 'refused' });
  };
  const complain = async (n: number, customerId: string) => {
    for (let i = 0; i < n; i++) {
      const order = await createOrder(shop.id, customerId, { status: 'delivered' });
      await Refund.create({ orderId: order.id, amount: 10, reason: 'Cold again' });
    }
  };

  it('add up, but one alone is never enough to stand out', () => {
    expect(pointsFor(3, { from: 3, points: 30 })).toBe(30);
    expect(pointsFor(300, { from: 3, points: 30 })).toBe(60);
    expect(scoreOf([{ points: 100 }], { high: 70 })).toBe(69);
    expect(scoreOf([{ points: 40 }, { points: 45 }], { high: 70 })).toBe(85);
    expect(scoreOf([{ points: 90 }, { points: 90 }], { high: 70 })).toBe(100);
    const sign = { rule: 'cancels' as const, count: 6, from: 5, days: 30, points: 30 };
    expect(isNews([sign], [sign])).toBe(false);
    expect(isNews([{ ...sign, count: 9 }], [sign])).toBe(true);
    expect(isNews([{ ...sign, rule: 'refund_asks' }], [sign])).toBe(true);
  });

  it('ask a person to look, say why, and change nothing for anyone', async () => {
    const { id } = await me();
    await complain(3, id);
    await assess(deps);
    // Thirty points: not worth anybody's time yet.
    expect(await RiskAssessment.count({ subjectKind: 'customer' })).toBe(0);
    await failing(3, id);
    await assess(deps);
    await assess(deps);
    expect(await RiskAssessment.count({ subjectKind: 'customer' })).toBe(1);
    expect(await me()).toMatchObject({ limits: [] });
    await place({ paymentMethod: 'mpesa' });
    const boss = await admin('super_admin');
    const { body } = await boss.get('/v1/admin/assessments?view=customer').expect(200);
    expect(body.rows).toMatchObject([{ subject: { kind: 'customer', id }, score: 60, level: 'look' }]);
    expect(body.rows[0].signs).toMatchObject([
      { rule: 'refund_asks', count: 3, innocent: expect.any(String) },
      { rule: 'refused_cash', count: 3 },
    ]);
    const path = `/v1/admin/assessments/${body.rows[0].id}`;
    await boss.post(path, { outcome: 'innocent' }).expect(400);
    await boss
      .post(path, { outcome: 'innocent', reason: 'One rider who couldn’t find the gate' })
      .expect(200);
    await boss.post(path, { outcome: 'watching', reason: 'Changed my mind about it' }).expect(409);
    // The same signs don't come back. More of them do.
    await assess(deps);
    expect(await RiskAssessment.count({ outcome: { $exists: false }, subjectKind: 'customer' })).toBe(0);
    await failing(3, id);
    await assess(deps);
    const again = await RiskAssessment.findOne({
      outcome: { $exists: false },
      subjectKind: 'customer',
    }).orFail();
    await boss
      .post(`/v1/admin/assessments/${again.id}`, { outcome: 'case_opened', reason: 'It goes on' })
      .expect(200);
    expect(await Case.findOne().orFail()).toMatchObject({ subjectId: id, kind: 'fraud', status: 'open' });
    expect(await me()).toMatchObject({ limits: [] });
  });

  it('see several accounts on one phone that go wrong together', async () => {
    const others = await Promise.all(['0799111221', '0799111222', '0799111223'].map((p) => signIn(app, p)));
    expect(others).toHaveLength(3);
    const people = await Account.find({
      phone: { $in: ['254799111221', '254799111222', '254799111223', '254712345678'] },
    });
    await SignInEvent.create(
      people.map((p) => ({
        kind: 'verified',
        phoneHash: markOf(deps, p.phone),
        deviceHash: 'one-phone',
        ipHash: 'x',
        at: new Date(),
        expiresAt: new Date(Date.now() + 1e6),
      })) as never,
    );
    for (const p of people) await failing(1, p.id);
    await assess(deps);
    const found = await RiskAssessment.find({ subjectKind: 'customer' });
    expect(found.map((f) => f.subjectId).sort()).toEqual(people.map((p) => p.id).sort());
    expect(found[0]!.signs.map((s) => s.rule).sort()).toEqual(['same_door', 'shared_phone']);
    expect((await Account.find({})).flatMap((a) => a.limits)).toEqual([]);
  });

  it('about staff are hidden from the person and from everyone who doesn’t manage staff', async () => {
    const boss = await admin('super_admin');
    const nosy = await staff('super_admin', 'nosy');
    const theirs = await nosy.signIn(app);
    const about = await RiskAssessment.create({
      subjectKind: 'staff',
      subjectId: nosy.user.id,
      score: 60,
      signs: [{ rule: 'private_details', count: 60, from: 30, days: 1, points: 60 }],
    });
    expect((await boss.get('/v1/admin/assessments').expect(200)).body.rows).toHaveLength(1);
    expect((await theirs.get('/v1/admin/assessments').expect(200)).body).toMatchObject({ rows: [], open: 0 });
    await theirs.get(`/v1/admin/assessments/${about.id}`).expect(404);
    await theirs
      .post(`/v1/admin/assessments/${about.id}`, { outcome: 'innocent', reason: 'That was me' })
      .expect(404);
    await refused(
      RiskAssessment.updateOne(
        { id: about.id },
        {
          $set: {
            outcome: 'innocent',
            note: 'That was me',
            reviewedBy: nosy.user.id,
            reviewedAt: new Date(),
          },
        },
      ),
      /not_themselves/,
    );
    await boss
      .post(`/v1/admin/assessments/${about.id}`, { outcome: 'case_opened', reason: 'Look closer' })
      .expect(409);
    await boss
      .post(`/v1/admin/assessments/${about.id}`, { outcome: 'innocent', reason: 'Busy day of checks' })
      .expect(200);
  });

  it('notice staff who keep trying what they may not do', async () => {
    const support = await admin('support');
    for (let i = 0; i < 12; i++) await support.get('/v1/admin/team').expect(403);
    await assess(deps);
    expect(await RiskAssessment.findOne({ subjectKind: 'staff' }).orFail()).toMatchObject({
      signs: [{ rule: 'refused_actions', count: 12 }],
    });
  });

  it('follow the numbers staff choose, and stop when switched off', async () => {
    const { id } = await me();
    await complain(2, id);
    const value = await configAt('risk');
    const set = (extra: object) =>
      ConfigVersion.create({
        key: 'risk',
        value: { ...value, ...extra },
        effectiveFrom: new Date(),
        by: 'test',
      } as never);
    await set({ rules: { ...value.rules, refund_asks: { on: true, from: 1, points: 50 } } });
    await assess(deps);
    expect(await RiskAssessment.findOne({ subjectId: id }).orFail()).toMatchObject({ score: 69 });
    await set({ on: false });
    const boss = await admin('super_admin');
    await boss.post('/v1/admin/assessments/check').expect(409);
    await (await admin('verification')).get('/v1/admin/assessments').expect(403);
  });
});

describe('the console', () => {
  it('shows nothing about disputes, evidence or signs to anyone who isn’t staff for it', async () => {
    const order = await delivered();
    const { id } = (await dispute(amina, { category: 'damaged', orderId: order.id }).expect(201)).body;
    const paths = [`/v1/admin/disputes/${id}/evidence`, '/v1/admin/assessments', `/v1/admin/disputes/${id}`];
    for (const path of paths) {
      await request(app).get(path).expect(401);
      // A customer's own key, with and without the console's.
      for (const headers of [{}, { 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN }])
        await request(app)
          .get(path)
          .set({ Authorization: `Bearer ${amina.token}`, ...headers })
          .expect(401);
    }
    const finance = await admin('verification');
    for (const path of paths) await finance.get(path).expect(403);
    await finance
      .post(`/v1/admin/disputes/${id}/decide`, { decision: 'upheld', atFault: 'kiosk', text: say() })
      .expect(403);
    expect(await AuditLog.count({ outcome: 'denied' })).toBeGreaterThanOrEqual(4);
    // Rider operations works with riders only.
    await (
      await admin('rider_ops')
    )
      .get(`/v1/admin/disputes/${id}/evidence`)
      .expect((r) => expect([403, 404]).toContain(r.status));
  });

  it('doesn’t let anybody make themselves more than they are', async () => {
    const support = await staff('support');
    const it = await support.signIn(app);
    for (const [path, body] of [
      [`/v1/admin/team/${support.user.id}/role`, { role: 'super_admin', reason: 'I need it' }],
      ['/v1/admin/settings/approvals', { value: {}, note: 'No limits please' }],
    ] as const)
      expect([403, 404]).toContain((await it.post(path, body)).status);
    expect((await AdminUser.findById(support.user.id).orFail()).role).toBe('support');
  });

  it('keeps the audit log out of everyone’s reach', async () => {
    const boss = await admin('super_admin');
    const entry = await AuditLog.findOne().orFail();
    for (const verb of ['put', 'patch', 'post'] as const)
      expect((await boss[verb](`/v1/admin/audit/${entry.id}`, { action: 'Nothing happened' })).status).toBe(
        404,
      );
    expect((await request(app).delete(`/v1/admin/audit/${entry.id}`).set(boss.headers)).status).toBe(404);
    await refused(rows(sql`update audit_logs set action = 'Nothing' where id = ${entry.id}`), /./);
    await refused(rows(sql`delete from audit_logs`), /./);
    expect(await TicketEvent.count()).toBe(0);
  });
});
