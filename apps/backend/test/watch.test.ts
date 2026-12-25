import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { rows, type DocOf } from '../src/database/model';
import { AdminSession, AdminUser, AuditLog } from '../src/models/admin';
import { Contact, Disclosure, Purge } from '../src/models/care';
import { Address } from '../src/models/commerce';
import { Account, Session, SignInEvent } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { seed } from '../src/seed';
import { usualFor } from '../src/services/insights';
import { dataOf } from '../src/services/privacy';
import { purgeNow } from '../src/services/purge';
import { orderFlow } from '../src/services/watch';
import { createAdmin, createOrder, joinStaff, signIn, testDeps, type Client, type TestDeps } from './helpers';

const DAY = 86_400_000;
const reason = 'Agreed on the phone';
type Role = Parameters<typeof createAdmin>[1];
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
const staff = async (role: Role, who?: string) => (await createAdmin(deps, role, who)).signIn(app);

beforeEach(async () => {
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  await AdminUser.deleteMany({});
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  amina = await signIn(app, '0712345678');
});

const place = async (extra: object = {}) => {
  const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
  const res = await amina.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items: [{ productId: samosa.id, qty: 4 }],
    fulfilment: 'delivery',
    addressId: (await Address.findOne().orFail()).id,
    paymentMethod: 'cash',
    ...extra,
  });
  expect(res.status).toBe(201);
  return Order.findById(res.body.id).orFail();
};
/** The placing time can't be changed through the model. */
const movedTo = (id: string, at: Date) =>
  rows(sql`update orders set created_at = ${at.toISOString()}::timestamptz where id = ${id}`);

describe('Pulse', () => {
  it('sets a finished day and this week beside today, cut by the country’s clock', async () => {
    const boss = await staff('operations');
    const pulse = async () => (await boss.get('/v1/admin/overview').expect(200)).body;
    const orders = async () =>
      (await pulse()).metrics.find((m: { key: string }) => m.key === 'orders') as Record<string, number>;
    const before = await orders();
    await place();
    expect(await orders()).toMatchObject({
      now: before.now! + 1,
      week: before.week! + 1,
      closed: before.closed,
    });

    // One minute before midnight in Nairobi belongs to yesterday, whatever the time in London is.
    const nairobi = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    const old = await place();
    await movedTo(old.id, new Date(Date.parse(`${nairobi}T00:00:00Z`) - 3 * 3_600_000 - 60_000));
    expect(await orders()).toMatchObject({ now: before.now! + 1, closed: before.closed! + 1 });
    expect((await pulse()).utcOffset).toBe(3);
  });

  it('calls a figure unusual only with two weeks to go by', () => {
    expect(usualFor([5, 6, 5])).toBeNull();
    expect(usualFor([...Array(10).fill(5), ...Array(18).fill(0)])).toBeNull();
    expect(usualFor(Array(28).fill(20))).toEqual({ from: 15, to: 25 });
    const swinging = usualFor(Array.from({ length: 28 }, (_, i) => (i % 2 ? 10 : 30)))!;
    expect(swinging).toEqual({ from: 0, to: 40 });
  });

  it('keeps each person’s own figures, and no more than five', async () => {
    const boss = await staff('operations');
    const other = await staff('finance');
    await boss.put('/v1/admin/me/pins', { keys: ['orders', 'gmv'] }).expect(200);
    await boss.put('/v1/admin/me/pins', { keys: ['a', 'b', 'c', 'd', 'e', 'f'] }).expect(400);
    expect((await boss.get('/v1/admin/overview')).body.pins).toEqual(['orders', 'gmv']);
    expect((await other.get('/v1/admin/overview')).body.pins).toEqual([]);
  });
});

describe('people who never ordered', () => {
  it('are listed longest first, noted once called, and leave the list when they order', async () => {
    const support = await staff('support');
    const zuri = await signIn(app, '0799000222', 'Zuri New');
    const list = async () => (await support.get('/v1/admin/customers?view=never').expect(200)).body.rows;
    const find = async () => (await list()).find((r: { id: string }) => r.id === zuri.me.id);
    expect(await find()).toMatchObject({ name: 'Zuri New', contacted: null });
    await support
      .post('/v1/admin/contacts', {
        kind: 'customer',
        id: zuri.me.id,
        channel: 'call',
        outcome: 'call_back',
        note: 'Busy, ring on Friday',
      })
      .expect(200);
    expect(await find()).toMatchObject({ contacted: { outcome: 'call_back' } });
    // The audit log says that it happened. What was said stays in the record that goes with the person.
    const entry = await AuditLog.findOne({ action: 'Noted a contact' }).orFail();
    expect(entry).toMatchObject({ subjectKind: 'customer', subjectId: zuri.me.id });
    expect(JSON.stringify(entry)).not.toContain('Friday');

    // Support works from the list on the page. Taking it away as a file is for those who may download.
    await support.get('/v1/admin/reports/never_ordered?format=csv').expect(403);
    const boss = await staff('super_admin');
    const file = await boss.get('/v1/admin/reports/never_ordered?format=csv').expect(200);
    const csv = Buffer.from(file.body.base64, 'base64').toString();
    expect(csv).toContain('Zuri New');
    expect(csv).toContain('call back');
    expect(csv).not.toContain('799000222');

    await place();
    expect((await list()).some((r: { id: string }) => r.id === amina.me.id)).toBe(false);
  });

  it('have their contacts in a copy of their data, and lose them for good after deletion', async () => {
    const support = await staff('support');
    const zuri = await signIn(app, '0799000222', 'Zuri New');
    const note = {
      kind: 'customer',
      id: zuri.me.id,
      channel: 'call',
      outcome: 'reached',
      note: 'All is well',
    };
    await support.post('/v1/admin/contacts', note).expect(200);
    expect((await dataOf(zuri.me.id)).contacts).toMatchObject([{ how: 'call', note: 'All is well' }]);
    await Account.updateOne(
      { id: zuri.me.id },
      { $set: { 'deletion.requestedAt': new Date(0), 'deletion.purgeAfter': new Date(0) } },
    );
    await purgeNow(deps);
    expect(await Contact.count({ accountId: zuri.me.id })).toBe(0);
    expect(await Purge.findOne({}).sort({ at: -1 })).toMatchObject({ accounts: 1 });
  });

  it('can’t be noted by a role that can’t open the record', async () => {
    const rider = await Rider.findOne({}).orFail();
    const note = { kind: 'rider', id: rider.id, channel: 'call', outcome: 'reached', note: 'Papers' };
    await (await staff('verification')).post('/v1/admin/contacts', note).expect(403);
    await (await staff('analyst')).post('/v1/admin/contacts', note).expect(403);
    await (await staff('rider_ops')).post('/v1/admin/contacts', note).expect(200);
  });
});

describe('one customer’s story', () => {
  it('runs from joining to a second order, with staff and orders in one list', async () => {
    const support = await staff('support');
    const read = async () => (await support.get(`/v1/admin/customers/${amina.me.id}`).expect(200)).body;
    const step = (body: { trail: { step: string; at: string | null }[] }, name: string) =>
      body.trail.find((s) => s.step === name)!.at;
    await Order.count();
    const first = await place();
    const once = await read();
    expect(step(once, 'Joined')).toBe(once.joined);
    expect(step(once, 'Placed a first order')).toBeTruthy();
    await place();
    expect(step(await read(), 'Placed a second order')).toBeTruthy();
    await support
      .post(`/v1/admin/customers/${amina.me.id}/sign-out`, { reason: 'Lost her phone' })
      .expect(200);
    const after = await read();
    expect(after.timeline).toContainEqual(
      expect.objectContaining({
        what: `Placed order ${first.number}`,
        link: { kind: 'order', id: first.id },
      }),
    );
    expect(after.timeline).toContainEqual(
      expect.objectContaining({ what: 'Signed a customer out everywhere', detail: 'Lost her phone' }),
    );
    const times = after.timeline.map((e: { at: string }) => e.at);
    expect(times).toEqual([...times].sort().reverse());
    // The PIN that hands over an order is nowhere in it.
    expect(JSON.stringify(after)).not.toMatch(/pin/i);
    expect(await Session.count({ accountId: amina.me.id })).toBe(0);
    await amina.call('get', '/v1/me').expect(401);
  });
});

describe('where orders wait', () => {
  it('calls an order stuck once its step takes too long, and leaves alone what isn’t late', async () => {
    const now = new Date();
    const late = await place();
    const soon = await place();
    const unpaid = await place();
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const at = (id: string, minutes: number, extra: object = {}) =>
      Order.updateOne({ id }, { $set: { history: [{ status: 'pending', at: ago(minutes) }], ...extra } });
    await at(late.id, 40);
    await at(soon.id, 5);
    await at(unpaid.id, 90, { paymentMethod: 'mpesa', paymentStatus: 'processing' });
    const flow = await orderFlow(now);
    const stuck = flow.stuck.map((o) => o.id);
    expect(stuck).toContain(late.id);
    expect(stuck).not.toContain(soon.id);
    expect(stuck).not.toContain(unpaid.id);
    const pending = flow.states.find((s) => s.status === 'pending')!;
    expect(pending.stuck).toBe(flow.stuck.filter((o) => o.status === 'pending').length);
  });

  it('gives the reasons orders ended, and names a shop only when there are enough to compare with', async () => {
    const support = await staff('support');
    await Order.deleteMany({});
    const one = await place();
    const { id: _id, number: _number, clientKey: _key, ...like } = await Order.findById(one.id).orFail();
    const shops = await Business.find({ status: 'active' }).limit(6);
    let n = 0;
    const fill = async (businessId: string, turned: number) => {
      for (let i = 0; i < 10; i++)
        await Order.create({
          ...like,
          businessId,
          number: `T${n++}`,
          deliveryPinHash: undefined,
          ...(i < turned && { status: 'rejected' as const, closeReason: 'Out of stock' }),
        });
    };
    for (const [i, s] of shops.slice(0, 4).entries()) await fill(s.id, i === 0 ? 8 : 1);
    const read = async () => (await support.get('/v1/admin/flow').expect(200)).body;
    expect(await read()).toMatchObject({
      outliers: [],
      ended: {
        orders: 11,
        reasons: [{ reason: 'Out of stock', how: 'Turned down by the shop', orders: 11 }],
      },
    });
    for (const s of shops.slice(4)) await fill(s.id, 1);
    expect((await read()).outliers).toMatchObject([
      { subject: { id: shops[0]!.id, name: shops[0]!.name }, value: 80, middle: 10, of: expect.any(Number) },
    ]);
  });
});

describe('shared details', () => {
  it('link shops on one Till and numbers on one phone, without hiding or stopping anyone', async () => {
    const boss = await staff('operations');
    const links = async () => (await boss.get('/v1/admin/links').expect(200)).body.links;
    const before = (await links()).length;
    const [a, b, c] = await Business.find({ status: 'active' }).limit(3);
    await Business.updateMany(
      { id: { $in: [a!.id, b!.id] } },
      { $set: { till: '765432', tillKind: 'till' } },
    );
    // A branch shares its owner's Till by design.
    await Business.updateOne({ id: c!.id }, { $set: { till: '111222', tillKind: 'till', parentId: a!.id } });
    await Business.updateOne({ id: a!.id }, { $set: { till: '765432' } });
    const device = randomUUID();
    const request = (await import('supertest')).default;
    for (const phone of ['0799000301', '0799000302', '0799000303']) {
      await request(app).post('/v1/auth/otp').set('x-device-id', device).send({ phone }).expect(200);
      await request(app)
        .post('/v1/auth/verify')
        .set('x-device-id', device)
        .send({ phone, code: '246810' })
        .expect(200);
    }
    expect(await SignInEvent.count({ kind: 'verified', deviceHash: { $exists: true } })).toBe(3);
    const found = await links();
    expect(found.length).toBe(before + 2);
    const till = found.find((l: { what: string }) => l.what === 'Paid to the same Till');
    expect(till.records.map((r: { id: string }) => r.id).sort()).toEqual([a!.id, b!.id].sort());
    expect(till.shared).not.toContain('765432');
    const phone = found.find((l: { what: string }) => l.what.startsWith('3 numbers'));
    expect(phone.records).toHaveLength(3);
    expect(phone.innocent).toBeTruthy();
    expect(await Business.count({ id: { $in: [a!.id, b!.id] }, status: 'active' })).toBe(2);
    await (await staff('finance')).get('/v1/admin/links').expect(403);
  });
});

describe('listings', () => {
  it('ask about a price far from its category’s, and never change it', async () => {
    const boss = await staff('operations');
    const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
    const odd = async () => (await boss.get('/v1/admin/products?view=odd').expect(200)).body.rows;
    const has = async () => (await odd()).find((p: { id: string }) => p.id === samosa.id);
    expect(await has()).toBeUndefined();
    // A category needs a few prices before it has a middle.
    const { id: _id, ...like } = samosa;
    for (let i = 0; i < 8; i++) await Product.create({ ...like, name: `Snack ${i}` });
    await Product.updateOne({ id: samosa.id }, { $set: { price: 90_000 } });
    expect((await has()).reason).toContain('Is the price right?');
    expect((await Product.findById(samosa.id).orFail()).price).toBe(90_000);
  });

  it('lose a photo and nothing else, and the shop is told why', async () => {
    const boss = await staff('operations');
    const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
    expect(samosa.images.length).toBeGreaterThan(0);
    deps.sent.length = 0;
    await boss
      .post(`/v1/admin/products/${samosa.id}`, { action: 'photo', reason: 'It shows someone else’s logo' })
      .expect(200);
    const after = await Product.findById(samosa.id).orFail();
    expect(after).toMatchObject({
      images: [],
      price: samosa.price,
      stock: samosa.stock,
      available: samosa.available,
    });
    expect(await AuditLog.findOne({ subjectKind: 'product', subjectId: samosa.id })).toMatchObject({
      before: expect.objectContaining({ images: samosa.images }),
    });
    await expect.poll(() => deps.sent.map((s) => s.message).join()).toContain('someone else’s logo');
  });
});

describe('what authorities are given', () => {
  const ask = {
    askedBy: 'DCI Mombasa, Insp. Otieno',
    authority: 'Court order 12 of 2026',
    receivedOn: '2026-12-20T08:00:00.000Z',
    disclosed: 'Name, phone and orders in November',
    told: 'not_allowed',
    toldNote: 'The order forbids it',
  };

  it('is recorded only after a second person agrees, and then for good', async () => {
    const boss = await staff('super_admin');
    const other = await staff('super_admin', 'other');
    const { body } = await boss.post('/v1/admin/disclosures', { ...ask, accountId: amina.me.id }).expect(200);
    expect(body.waiting).toBeTruthy();
    expect(await Disclosure.count()).toBe(0);
    await boss.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(403);
    await other.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(200);
    const { disclosures } = (await boss.get('/v1/admin/privacy').expect(200)).body;
    expect(disclosures).toMatchObject([
      {
        askedBy: ask.askedBy,
        by: 'super_admin@kiosk.co.ke',
        approvedBy: 'other@kiosk.co.ke',
        told: 'not_allowed',
      },
    ]);
    expect(await AuditLog.count({ sensitive: true, subjectId: amina.me.id })).toBe(1);
    await expect(rows(sql`delete from disclosures`)).rejects.toThrow();
    await expect(rows(sql`update disclosures set told = 'yes'`)).rejects.toThrow();
  });

  it('can’t be asked for without the power', async () => {
    await (await staff('operations')).post('/v1/admin/disclosures', ask).expect(403);
    await (await staff('analyst')).post('/v1/admin/disclosures', ask).expect(403);
  });
});

describe('staff sign-ins', () => {
  it('say where they came from, and stand out from a new address without locking anyone out', async () => {
    const boss = await createAdmin(deps, 'super_admin');
    const from = async (ip: string) => {
      await AdminUser.updateOne({ id: boss.user.id }, { $set: { lastTotpStep: 0 } });
      const request = (await import('supertest')).default;
      return request(app)
        .post('/v1/admin/auth/sign-in')
        .set({ 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN, 'X-Client-Ip': ip })
        .send({ email: boss.user.email, password: 'correct horse battery', code: boss.code() })
        .expect(200);
    };
    const odd = () => AuditLog.count({ action: 'Signed in from an address not seen before' });
    await from('41.90.1.1');
    await from('41.90.1.1');
    expect(await odd()).toBe(0);
    const { body } = await from('102.0.0.7');
    expect(await odd()).toBe(1);
    await from('102.0.0.7');
    expect(await odd()).toBe(1);
    const request = (await import('supertest')).default;
    const get = (path: string) =>
      request(app)
        .get(path)
        .set({ 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN, Authorization: `Bearer ${body.token}` })
        .expect(200);
    const sessions = (await get('/v1/admin/sessions')).body;
    expect(sessions.total).toBe(await AdminSession.count());
    expect(sessions.rows[0].ip).toBe('102.0.0.7');
    expect((await get('/v1/admin/overview')).body.attention).toContainEqual(
      expect.objectContaining({ title: '1 staff sign-in from a new address' }),
    );
  });
});

describe('growth', () => {
  it('counts how many reach a second order, and dates every definition', async () => {
    const analyst = await staff('analyst');
    const read = async () => (await analyst.get('/v1/admin/growth?weeks=4').expect(200)).body;
    const before = (await read()).funnel;
    await signIn(app, '0799000401', 'Neema New');
    const { funnel, sources, definitions } = await read();
    expect(funnel[0].people).toBe(before[0].people + 1);
    expect(funnel.map((s: { people: number }) => s.people)).toEqual(
      [...funnel.map((s: { people: number }) => s.people)].sort((a, b) => b - a),
    );
    expect(sources.reduce((n: number, s: { joined: number }) => n + s.joined, 0)).toBe(funnel[0].people);
    expect(definitions.every((d: { since: string }) => /^\d{4}-\d\d-\d\d$/.test(d.since))).toBe(true);
    expect((await Session.count()) > 0).toBe(true);
  });
});

describe('the audit log about one record', () => {
  it('can be exported on its own', async () => {
    const boss = await staff('super_admin');
    await boss.post(`/v1/admin/customers/${amina.me.id}/sign-out`, { reason: 'Lost her phone' }).expect(200);
    const from = new Date(Date.now() - 30 * DAY).toISOString();
    const { body } = await boss.get(`/v1/admin/reports/audit?about=${amina.me.id}&from=${from}`).expect(200);
    const lines = Buffer.from(body.base64, 'base64').toString().trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Lost her phone');
  });
});

describe('people who may be working together', () => {
  let watcher: Awaited<ReturnType<typeof staff>>;
  beforeEach(async () => void (watcher = await staff('operations')));
  const signals = async (what: string) =>
    (await watcher.get('/v1/admin/cases').expect(200)).body.signals.filter(
      (x: { what: string }) => x.what === what,
    );

  it('are pointed out when one rider carries nearly everything between one shop and one customer', async () => {
    const kevin = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    const other = await Rider.findOne({ id: { $ne: kevin.id } }).orFail();
    const done = { status: 'delivered' as const, deliveryMode: 'kiosk_rider' as const };
    const what = 'Same shop, same customer, same rider';
    for (let i = 0; i < 7; i++) await createOrder(shop.id, amina.me.id, { ...done, riderId: kevin.id });
    expect(await signals(what)).toEqual([]);
    await createOrder(shop.id, amina.me.id, { ...done, riderId: kevin.id });
    expect(await signals(what)).toMatchObject([{ subject: { kind: 'rider', id: kevin.id }, count: 8 }]);
    // A flag is only something to look at: the rider still works.
    expect((await Rider.findById(kevin.id).orFail()).suspended).toBe(false);
    // Somebody whose orders go with any rider is an ordinary regular.
    for (let i = 0; i < 3; i++) await createOrder(shop.id, amina.me.id, { ...done, riderId: other.id });
    expect(await signals(what)).toEqual([]);
  });

  it('are pointed out when staff keep ordering from their own shop, and are not stopped', async () => {
    const worker = await signIn(app, '0799000402', 'Worker One');
    await joinStaff(worker, shop.id, 'cashier');
    const what = 'Orders from their own shop, or carried by themselves';
    for (let i = 0; i < 5; i++) {
      await createOrder(shop.id, amina.me.id, { status: 'delivered' });
      await createOrder(shop.id, worker.me.id, { status: 'delivered' });
    }
    expect(await signals(what)).toMatchObject([
      { subject: { kind: 'customer', id: worker.me.id }, count: 5 },
    ]);
  });
});
