import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Tracking } from '@kiosk/validation';
import sharp from 'sharp';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DocOf } from '../src/database/model';
import { createApp } from '../src/app';
import { AdminUser, AuditLog } from '../src/models/admin';
import { Address } from '../src/models/commerce';
import { Job, LocationPing } from '../src/models/delivery';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { balance } from '../src/services/ledger';
import { attachSockets, makeTicket, moveRider } from '../src/services/tracking';
import { createAdmin, joinStaff, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

const folder = join(tmpdir(), `kiosk-test-${randomUUID()}`);
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client, hassan: Client, kevin: Client;
let shop: DocOf<typeof Business>;
let addressId: string;

beforeEach(async () => {
  deps = testDeps({ UPLOAD_DIR: folder });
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
const ready = async (id: string) => {
  await move(id, { status: 'accepted' }).expect(200);
  await move(id, { status: 'preparing' }).expect(200);
  await move(id, { status: 'ready', deliveryMode: 'kiosk_rider' }).expect(200);
};
const online = (who = kevin) => who.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
const jobs = async (who = kevin) => (await who.call('get', '/v1/rider/jobs').expect(200)).body;
const accept = (id: string, who = kevin) => who.call('post', `/v1/rider/jobs/${id}/accept`);
const upload = async (who: Client, purpose: string, contentType = 'image/jpeg', real?: Buffer) => {
  const start = contentType === 'application/pdf' ? Buffer.from('%PDF-1.7') : Buffer.from([0xff, 0xd8, 0xff]);
  const data = real ?? Buffer.concat([start, Buffer.from('the rest of the file')]);
  const { body } = await who
    .call('post', '/v1/uploads', { purpose, contentType, size: data.length })
    .expect(201);
  const url = new URL(body.url);
  await request(app)
    .put(url.pathname + url.search)
    .set('Content-Type', contentType)
    .send(data)
    .expect(200);
  return body.key as string;
};
/** Takes an order all the way to "on the way" with Kevin. */
const ride = async (extra: object = {}) => {
  const order = await place(extra);
  await ready(order.id);
  await online();
  const { offers } = await jobs();
  await accept(offers[0].id).expect(200);
  await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/pickup`).expect(200);
  return { order, jobId: offers[0].id as string };
};
const confirm = (id: string, pin: string, who = kevin) =>
  who.call('post', `/v1/rider/drops/${id}/confirm`, { pin });

describe('a delivery', () => {
  it('goes from basket to paid rider, with the PIN checked on the server only', async () => {
    const order = await place();
    await ready(order.id);
    expect((await jobs()).offers).toEqual([]);
    await online();
    const { offers } = await jobs();
    expect(offers).toMatchObject([
      {
        status: 'offered',
        earnings: 110,
        cash: 725,
        pickup: { phone: null },
        drops: [{ phone: null, building: '' }],
      },
    ]);
    const mine = (await accept(offers[0].id).expect(200)).body;
    expect(mine.drops[0]).toMatchObject({ phone: '254712345678', building: 'House 14', collectCash: 725 });
    await kevin.call('post', `/v1/rider/jobs/${mine.id}/pickup`).expect(200);

    const wrong = String((Number(order.deliveryPin) + 1) % 10_000).padStart(4, '0');
    expect((await confirm(order.id, wrong)).body.error.code).toBe('WRONG_PIN');
    const done = await confirm(order.id, order.deliveryPin).expect(200);
    expect(done.body).toMatchObject({ status: 'completed', earnings: 110 });
    await confirm(order.id, order.deliveryPin).expect(404);

    // The PIN appears in nothing the rider or the business was sent.
    for (const [who, path] of [
      [kevin, '/v1/rider/jobs'],
      [kevin, '/v1/rider/history'],
      [kevin, `/v1/rider/jobs/${mine.id}`],
      [hassan, `/v1/business/orders/${order.id}`],
    ] as const)
      expect((await who.call('get', path).expect(200)).text.toLowerCase()).not.toContain('pin"');

    const me = (await kevin.call('get', '/v1/rider/me')).body;
    expect(me).toMatchObject({ status: 'online', earnedToday: 110, deliveredToday: 1, cashInHand: 725 });
    const money = (await kevin.call('get', '/v1/rider/earnings')).body;
    expect(money).toMatchObject({ today: 110, deliveriesToday: 1, owed: 110, cashHeld: 725, available: 0 });
    // Rider pay is worked out from the distance, never as a share of the fee.
    expect(await balance('rider_cost')).toBe(110);
    expect(await balance('delivery_revenue')).toBe(110);
  });

  it('stops guessing the PIN after five tries', async () => {
    const { order } = await ride();
    const wrong = String((Number(order.deliveryPin) + 1) % 10_000).padStart(4, '0');
    for (let i = 0; i < 5; i++) await confirm(order.id, wrong).expect(400);
    await confirm(order.id, order.deliveryPin).expect(429);
    expect((await Order.findById(order.id).orFail()).status).toBe('on_the_way');
  });

  it('puts nearby orders on one trip and pays one first drop', async () => {
    const [a, b] = [await place(), await place()];
    await ready(a.id);
    await ready(b.id);
    await online();
    const { offers } = await jobs();
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ earnings: 150, drops: [{}, {}], cash: 1450 });
    await accept(offers[0].id).expect(200);
    await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/pickup`).expect(200);
    const statuses = async () =>
      (await Order.find({ id: { $in: [a.id, b.id] } }).sort({ number: 1 })).map((o) => o.status);
    expect(await statuses()).toEqual(['on_the_way', 'picked_up']);
    await confirm(a.id, a.deliveryPin).expect(200);
    expect(await statuses()).toEqual(['delivered', 'on_the_way']);
    const end = await kevin.call('post', `/v1/rider/drops/${b.id}/fail`, { reason: 'no_answer' }).expect(200);
    // One delivered at 110, one failed at 60.
    expect(end.body).toMatchObject({ status: 'completed', earnings: 170 });
    expect((await Rider.findOne({ plate: 'KMFA 123B' }).orFail()).cashInHand).toBe(725);
  });

  it('shows riders roughly where a drop is until it is theirs, and again once it is done', async () => {
    const home = (await Address.findById(addressId).orFail()).location!.coordinates;
    const order = await place();
    await ready(order.id);
    await online();
    const offer = (await jobs()).offers[0];
    const hidden = (drop: { at: { lng: number; lat: number } }) => {
      expect(drop).toMatchObject({ landmark: '', building: '', phone: null, customer: expect.any(String) });
      expect([drop.at.lng, drop.at.lat]).not.toEqual(home);
      expect(drop.at.lng).toBe(Math.round(home[0]! * 100) / 100);
    };
    hidden(offer.drops[0]);
    expect(offer.drops[0].customer).toBe('Customer');
    const mine = (await accept(offer.id).expect(200)).body.drops[0];
    expect([mine.at.lng, mine.at.lat]).toEqual(home);
    expect(mine.phone).toBe('254712345678');
    await kevin.call('post', `/v1/rider/jobs/${offer.id}/pickup`).expect(200);
    await confirm(order.id, order.deliveryPin).expect(200);
    hidden((await kevin.call('get', '/v1/rider/history').expect(200)).body.jobs[0].drops[0]);
  });

  it('lets the shop reach the customer for a week after the order, and no longer', async () => {
    const order = await place();
    const see = async () => (await hassan.call('get', `/v1/business/orders/${order.id}`).expect(200)).body;
    expect((await see()).customer.phone).toBe('254712345678');
    await move(order.id, { status: 'rejected', reason: 'Out of stock' }).expect(200);
    expect((await see()).customer.phone).toBe('254712345678');
    await Order.updateOne(
      { id: order.id },
      {
        $set: {
          history: (await Order.findById(order.id).orFail()).history.map((h) => ({
            ...h,
            at: new Date(Date.now() - 8 * 86_400_000),
          })),
        },
      },
    );
    const later = await see();
    expect(later.customer).toMatchObject({ phone: null });
    expect(later.address).toMatchObject({ landmark: '', building: '' });
    expect(later.instructions).toBeNull();
  });

  it('tells each customer about each step once, however many orders share the trip', async () => {
    await settled();
    deps.sent.length = 0;
    const [a, b] = [await place(), await place()];
    await ready(a.id);
    await ready(b.id);
    await online();
    const { offers } = await jobs();
    await accept(offers[0].id).expect(200);
    await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/pickup`).expect(200);
    await settled();
    await confirm(a.id, a.deliveryPin).expect(200);
    await settled();
    await confirm(b.id, b.deliveryPin).expect(200);
    await settled();
    const onTheWay = deps.sent.filter((m) => m.message.includes('is on the way'));
    expect(onTheWay.map((m) => /K-\d+/.exec(m.message)?.[0]).sort()).toEqual([a.number, b.number].sort());
  });

  it('gives a job to one rider only, and one job at a time', async () => {
    const mercy = await signIn(app, '0745220117');
    await Rider.updateMany({}, { $set: { estate: 'Nyali' } });
    const a = await place();
    await ready(a.id);
    await online();
    await online(mercy);
    const [offer] = (await jobs()).offers;
    const both = await Promise.all([accept(offer.id), accept(offer.id, mercy)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = both[0]!.status === 200 ? kevin : mercy;
    const loser = winner === kevin ? mercy : kevin;
    await loser.call('get', `/v1/rider/jobs/${offer.id}`).expect(404);
    await loser.call('post', `/v1/rider/jobs/${offer.id}/pickup`).expect(409);
    await confirm(a.id, a.deliveryPin, loser).expect(404);
    await winner.call('post', '/v1/rider/status', { status: 'offline' }).expect(409);
  });

  it('returns stock and refunds the customer when a paid delivery fails', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await amina.call('post', '/v1/payments/start', { orderId: order.id }).expect(200);
    await amina.call('post', `/v1/payments/${order.id}/simulate`, { outcome: 'paid' }).expect(200);
    await ready(order.id);
    await online();
    const [offer] = (await jobs()).offers;
    expect(offer.cash).toBe(0);
    await accept(offer.id).expect(200);
    await kevin.call('post', `/v1/rider/jobs/${offer.id}/pickup`).expect(200);
    await kevin.call('post', `/v1/rider/drops/${order.id}/fail`, { reason: 'bad_address' }).expect(200);
    expect(await Refund.find()).toMatchObject([{ amount: 725, kind: 'cancelled', status: 'requested' }]);
    expect((await Product.findOne({ name: 'Beef Samosa ×3' }).orFail()).stock).toBe(60);
    expect(await Order.findById(order.id).orFail()).toMatchObject({
      status: 'cancelled',
      failReason: 'bad_address',
      flags: ['no_location'],
    });
    expect(await balance('business_payable')).toBe(0);
  });

  it('can be handed back before pickup, and holds back riders with too much cash', async () => {
    const order = await place();
    await ready(order.id);
    await Rider.updateMany({}, { $set: { cashInHand: 4500 } });
    await online();
    expect((await jobs()).offers).toEqual([]);
    await Rider.updateMany({}, { $set: { cashInHand: 0 } });
    const [offer] = (await jobs()).offers;
    await accept(offer.id).expect(200);
    await kevin.call('post', `/v1/rider/jobs/${offer.id}/release`).expect(200);
    expect({ riderId: undefined, ...(await Order.findById(order.id).orFail()) }).toMatchObject({
      status: 'ready',
      riderId: undefined,
    });
    expect((await jobs()).offers).toEqual([]);
    expect(await Job.findById(offer.id).orFail()).toMatchObject({ status: 'offered' });
  });

  it('can be taken off a rider who never comes, by staff who may, and only before pickup', async () => {
    const order = await place();
    await ready(order.id);
    await online();
    const [offer] = (await jobs()).offers;
    const boss = await (await createAdmin(deps, 'rider_ops')).signIn(app);
    await AdminUser.deleteMany({ role: 'finance' });
    const money = await (await createAdmin(deps, 'finance')).signIn(app);
    const path = `/v1/admin/orders/${order.id}/unassign`;
    const reason = { reason: 'Not answering' };
    // Nobody has it yet.
    await boss.post(path, reason).expect(409);
    await accept(offer.id).expect(200);
    await money.post(path, reason).expect(403);
    expect((await money.get(`/v1/admin/orders/${order.id}`)).body.canUnassign).toBe(false);
    expect((await boss.get(`/v1/admin/orders/${order.id}`)).body.canUnassign).toBe(true);
    await boss.post(path, reason).expect(200);
    expect({ riderId: undefined, ...(await Order.findById(order.id).orFail()) }).toMatchObject({
      status: 'ready',
      riderId: undefined,
    });
    expect({ riderId: undefined, ...(await Job.findById(offer.id).orFail()) }).toMatchObject({
      status: 'offered',
      riderId: undefined,
    });
    expect(await Rider.findOne({ status: 'on_delivery' })).toBeNull();
    expect(await AuditLog.count({ action: /Took a job off a rider: Not answering/ })).toBe(1);
    // Back online, it isn't offered to the same rider again.
    await online();
    expect((await jobs()).offers).toEqual([]);

    await Job.deleteMany({});
    const second = await ride();
    await boss.post(`/v1/admin/orders/${second.order.id}/unassign`, reason).expect(409);
  });

  it('keeps suspended riders out', async () => {
    await Rider.updateMany({}, { $set: { suspended: true } });
    const res = await kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(403);
    expect(res.body.error.code).toBe('SUSPENDED');
  });

  it('takes collected cash by M-Pesa once Safaricom confirms it', async () => {
    const { order } = await ride();
    await confirm(order.id, order.deliveryPin).expect(200);
    const sent = await kevin.call('post', '/v1/rider/cash-in', { amount: 700 }).expect(200);
    expect(sent.body).toMatchObject({ status: 'pending', simulated: true });
    expect((await kevin.call('get', '/v1/rider/me')).body.cashInHand).toBe(725);
    await amina.call('get', `/v1/rider/cash-in/${sent.body.id}`).expect(403);
    await kevin.call('post', `/v1/rider/cash-in/${sent.body.id}/simulate`).expect(200);
    await kevin.call('post', `/v1/rider/cash-in/${sent.body.id}/simulate`).expect(409);
    expect((await kevin.call('get', '/v1/rider/me')).body.cashInHand).toBe(25);
    expect(await balance('mpesa')).toBe(700);
    expect(await balance('rider_cash')).toBe(25);
  });
});

describe('files', () => {
  it('accept only the promised file, and only from its owner', async () => {
    const { order } = await ride();
    const { body } = await kevin
      .call('post', '/v1/uploads', { purpose: 'proof', contentType: 'image/jpeg', size: 5 })
      .expect(201);
    const { pathname, search } = new URL(body.url);
    const put = (query: string, data = 'hello', type = 'image/jpeg') =>
      request(app)
        .put(pathname + query)
        .set('Content-Type', type)
        .send(Buffer.from(data));
    await put(search.replace(/signature=../, 'signature=xx')).expect(404);
    await put(search, 'hello there').expect(400);
    await put(search, 'hello', 'image/png').expect(400);
    const photo = (key: string) => kevin.call('post', `/v1/rider/drops/${order.id}/photo`, { key });
    expect((await photo(body.key)).body.error.code).toBe('NOT_UPLOADED');
    expect((await photo(await upload(hassan, 'product'))).body.error.code).toBe('BAD_FILE');
    await amina
      .call('post', '/v1/uploads', { purpose: 'proof', contentType: 'image/jpeg', size: 5 })
      .expect(404);
    await put(search).expect(200);
    // It says photo, but it isn't one.
    expect((await photo(body.key)).body.error.code).toBe('BAD_FILE');
    await photo(await upload(kevin, 'proof')).expect(200);
    expect((await Order.findById(order.id).orFail()).flags).toEqual([
      'photo_proof',
      'cash_without_pin',
      'no_location',
    ]);
    // A link to read isn't a link to write, and neither works on another file.
    await request(app)
      .get(pathname + search)
      .expect(404);
  });

  it('show product photos to everyone and documents to no one', async () => {
    const taken = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#c33' } })
      .withExif({ IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '4/1 1/1 1/1' } })
      .jpeg()
      .toBuffer();
    const key = await upload(hassan, 'product', 'image/jpeg', taken);
    await request(app).get(`/v1/photos/${key}`).expect(404);
    const product = {
      name: 'Mandazi',
      section: 'Snacks',
      price: 20,
      image: key,
      stock: 10,
      variants: [{ label: 'One', price: 20 }],
    };
    const made = await hassan.call('post', '/v1/business/products', product).expect(201);
    expect(made.body).toMatchObject({ images: [`/v1/photos/${key}`], stock: 10 });
    // Several people opening the shop at once make each copy only once, and never get the file as it was sent.
    const shown = await Promise.all(
      [1, 2, 3].map(() => request(app).get(`/v1/photos/${key}?size=small`).buffer(true)),
    );
    for (const res of shown) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('max-age=604800');
      const meta = await sharp(res.body as Buffer).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 480 });
      expect(meta.exif).toBeUndefined();
    }
    const large = await request(app).get(`/v1/photos/${key}`).expect(200);
    expect((await sharp(large.body as Buffer).metadata()).width).toBe(1080);
    await request(app).get(`/v1/photos/${key}?size=9999`).expect(404);
    const id = await upload(hassan, 'document', 'application/pdf');
    await request(app).get(`/v1/photos/${id}`).expect(404);
  });
});

describe('running the shop', () => {
  it('manages products, offers and staff within its own business', async () => {
    const other = await signIn(app, '0722000001');
    const mine = (await hassan.call('get', '/v1/business/products')).body.products;
    const body = { name: 'Chapati', section: 'Snacks', price: 50 };
    await other.call('put', `/v1/business/products/${mine[0].id}`, body).expect(404);
    await other.call('delete', `/v1/business/products/${mine[0].id}`).expect(200);
    expect(await Product.exists({ id: mine[0].id })).toBeTruthy();
    await hassan.call('put', `/v1/business/products/${mine[0].id}`, { ...body, blocked: false }).expect(400);
    await Product.updateOne({ id: mine[0].id }, { $set: { blocked: true, available: false } });
    const show = await hassan.call('post', `/v1/business/products/${mine[0].id}/available`, {
      available: true,
    });
    expect(show.body.error.code).toBe('BLOCKED');

    const offer = { name: 'Weekend deal', type: 'percent', value: 90, productIds: [mine[1].id], days: 3 };
    expect((await hassan.call('post', '/v1/business/promotions', offer)).body.error.code).toBe('TOO_BIG');
    await other.call('post', '/v1/business/promotions', { ...offer, value: 20 }).expect(404);
    const made = await hassan.call('post', '/v1/business/promotions', { ...offer, value: 20 }).expect(201);
    const id = made.body.promotions[0].id;
    const paused = await hassan.call('post', `/v1/business/promotions/${id}/active`, { active: false });
    expect(paused.body.promotions[0].active).toBe(false);
  });

  it('adds staff by phone, limits what they open, and removes them at once', async () => {
    const add = (staffRole: string) =>
      hassan.call('post', '/v1/business/staff', { phone: '0700000009', staffRole });
    await add('owner').expect(400);
    await add('inventory_manager').expect(201);
    const grace = await signIn(app, '0700000009', 'Grace Achieng');
    await grace.call('post', '/v1/me/role', { role: 'business' }).expect(200);
    await grace.call('get', '/v1/business/products').expect(200);
    for (const path of ['orders', 'finance', 'staff', 'promotions'])
      await grace.call('get', `/v1/business/${path}`).expect(403);
    expect((await grace.call('get', '/v1/business/home')).body.salesToday).toBeNull();
    const list = (await hassan.call('get', '/v1/business/staff')).body.staff;
    const row = list.find((s: { name: string }) => s.name === 'Grace Achieng');
    await hassan.call('delete', `/v1/business/staff/${row.id}`).expect(200);
    await grace.call('get', '/v1/business/products').expect(403);
    await hassan.call('delete', `/v1/business/staff/${list[0].id}`).expect(404);
    const manager = await signIn(app, '0700000010', 'Musa Ali');
    await joinStaff(manager, shop.id, 'manager');
    await manager.call('get', '/v1/business/staff').expect(403);
    const wanted = await hassan.call('post', '/v1/business/staff', {
      phone: '0722000001',
      staffRole: 'cashier',
    });
    expect(wanted.body.error.code).toBe('WORKS_ELSEWHERE');
  });
});

describe('live tracking', () => {
  let server: Server;
  let url: string;
  const open: Socket[] = [];
  beforeEach(async () => {
    server = createServer(app);
    const live = attachSockets(server, deps);
    await new Promise<void>((done) => server.listen(0, done));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
    return async () => {
      open.splice(0).forEach((s) => s.disconnect());
      await live.close();
    };
  });
  const connect = (auth: object) =>
    new Promise<Socket>((resolve, reject) => {
      const socket = io(url, { path: '/live', auth, reconnection: false, transports: ['websocket'] });
      open.push(socket);
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', reject);
    });
  const ask = (s: Socket, event: string, ...args: unknown[]) =>
    s.timeout(3000).emitWithAck(event, ...args) as Promise<{ ok: boolean }>;
  const next = (s: Socket, event = 'order:tracking') =>
    new Promise<Tracking>((resolve) => s.once(event, resolve));

  it('shows a delivery to its customer, business and rider, and to nobody else', async () => {
    const { order } = await ride();
    const brian = await signIn(app, '0700000001', 'Brian Mwangi');
    const otherShop = await signIn(app, '0722000001');
    const juma = await signIn(app, '0701772013');
    for (const [who, ok] of [
      [amina, true],
      [hassan, true],
      [kevin, true],
      [brian, false],
      [otherShop, false],
      [juma, false],
    ] as const) {
      const socket = await connect({ token: who.token });
      expect(await ask(socket, 'order:follow', order.id)).toEqual({ ok });
      expect((await who.call('get', `/v1/tracking/${order.id}`)).status).toBe(ok ? 200 : 404);
      expect(await ask(socket, 'admin:follow')).toEqual({ ok: false });
    }
    await expect(connect({ token: 'x'.repeat(40) })).rejects.toThrow('unauthenticated');
  });

  it('sends the customer the rider’s position, time left and status as they change', async () => {
    const { order } = await ride();
    const customer = await connect({ token: amina.token });
    await ask(customer, 'order:follow', order.id);
    const rider = await connect({ token: kevin.token });
    const moved = next(customer);
    expect(await ask(rider, 'rider:location', { lng: 39.715, lat: -4.02 })).toEqual({ ok: true });
    const seen = await moved;
    expect(seen).toMatchObject({ stage: 'on_the_way', rider: { lng: 39.715 }, live: true, simulated: false });
    expect(seen.etaMinutes).toBeGreaterThan(2);
    // Faster than the app sends, and someone who isn't a rider: both ignored.
    expect(await ask(rider, 'rider:location', { lng: 39.6, lat: -4 })).toEqual({ ok: false });
    expect(await ask(customer, 'rider:location', { lng: 39.6, lat: -4 })).toEqual({ ok: false });
    expect(await LocationPing.count()).toBe(1);

    await Rider.updateOne({ plate: 'KMFA 123B' }, { $set: { lastSeenAt: new Date(Date.now() - 6000) } });
    const arrived = next(customer);
    const { id } = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
    await moveRider(deps, id, { lng: 39.7195, lat: -3.9945 }, { simulated: true });
    expect(await arrived).toMatchObject({ stage: 'arrived', etaMinutes: 0, progress: 1, simulated: true });

    const finished = next(customer);
    await confirm(order.id, order.deliveryPin).expect(200);
    expect(await finished).toMatchObject({ stage: 'delivered', rider: null });
  });

  it('cuts off a phone that signs out, and a rider who hands the job back', async () => {
    const order = await place();
    await ready(order.id);
    await online();
    const { offers } = await jobs();
    await accept(offers[0].id).expect(200);
    const watching = await connect({ token: amina.token });
    const riding = await connect({ token: kevin.token });
    expect(await ask(watching, 'order:follow', order.id)).toEqual({ ok: true });
    expect(await ask(riding, 'order:follow', order.id)).toEqual({ ok: true });
    await settled();
    await kevin.call('post', `/v1/rider/jobs/${offers[0].id}/release`).expect(200);
    let heard = 0;
    riding.on('order:tracking', () => heard++);
    const seen = next(watching);
    await settled();
    await seen;
    expect(heard).toBe(0);
    const gone = new Promise((done) => watching.on('disconnect', done));
    await amina.call('post', '/v1/auth/logout').expect(200);
    expect(await gone).toBe('io server disconnect');
  });

  it('never tracks a rider who is offline', async () => {
    await kevin.call('post', '/v1/rider/location', { lng: 39.7, lat: -4 }).expect(200);
    expect((await Rider.findOne({ plate: 'KMFA 123B' }).orFail()).lastLocation).toBeUndefined();
    await kevin
      .call('post', '/v1/rider/status', { status: 'online', location: { lng: 39.7, lat: -4 } })
      .expect(200);
    expect((await Rider.findOne({ plate: 'KMFA 123B' }).orFail()).lastLocation).toBeTruthy();
    await kevin.call('post', '/v1/rider/status', { status: 'offline' }).expect(200);
    expect((await Rider.findOne({ plate: 'KMFA 123B' }).orFail()).lastLocation).toBeUndefined();
  });

  it('lets admin staff follow riders only if their role covers it, with a short-lived ticket', async () => {
    await AdminUser.deleteMany({});
    const { user } = await createAdmin(deps, 'rider_ops');
    const { user: verifier } = await createAdmin(deps, 'verification');
    const yes = await connect({ kind: 'admin', token: makeTicket(deps, user.id) });
    expect(await ask(yes, 'admin:follow')).toEqual({ ok: true });
    const no = await connect({ kind: 'admin', token: makeTicket(deps, verifier.id) });
    expect(await ask(no, 'admin:follow')).toEqual({ ok: false });
    // Anyone with the overview hears that something changed, and nothing about what it was.
    expect(await ask(no, 'admin:news')).toEqual({ ok: true });
    expect(await ask(await connect({ token: kevin.token }), 'admin:news')).toEqual({ ok: false });
    const news = next(no, 'admin:changed');
    await kevin.call('post', '/v1/rider/status', { status: 'online' }).expect(200);
    expect(await news).toEqual({ what: 'rider' });
    const placed = next(no, 'admin:changed');
    await place();
    expect(await placed).toEqual({ what: 'order' });
    const forged = makeTicket(deps, verifier.id).replace(String(verifier.id), String(user.id));
    await expect(connect({ kind: 'admin', token: forged })).rejects.toThrow('unauthenticated');
  });
});
