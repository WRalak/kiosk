import { randomUUID } from 'node:crypto';
import { openingConfig, type OpenState } from '@kiosk/validation';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { AuditLog } from '../src/models/admin';
import { Address } from '../src/models/commerce';
import { ConfigVersion } from '../src/models/finance';
import { Business, Order, Product, ShopHourChange, type BusinessDoc } from '../src/models/marketplace';
import { Payment } from '../src/models/payments';
import { seed } from '../src/seed';
import { availabilityOf, hoursForCustomer, isOpenAt } from '../src/services/hours';
import { closeUnanswered } from '../src/services/order-sweep';
import { createAdmin, joinStaff, signIn, testDeps, type Client } from './helpers';

let deps = testDeps();
let app = createApp(deps);
let amina: Client;
let hassan: Client;
let shop: string;
let addressId: string;
let item: string;

/** 22 December 2026 is a Tuesday. Mombasa is three hours ahead. */
const at = (time: string, day = '2026-12-22') => new Date(`${day}T${time}:00+03:00`);
const go = async (time: string, day?: string) => {
  vi.setSystemTime(at(time, day));
  await Promise.all([amina.renew(), hassan.renew()]);
};
const everyDay = (...periods: { from: string; to: string }[]) =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, periods }));
const eightToTen = everyDay({ from: '08:00', to: '22:00' });
const setHours = (body: object, who = hassan) => who.call('put', '/v1/business/hours', body);
const store = async () => (await request(app).get(`/v1/catalog/businesses/${shop}`).expect(200)).body;
const mine = async () => (await hassan.call('get', '/v1/business/me').expect(200)).body;
const order = (extra: object = {}) =>
  amina.call('post', '/v1/customer/orders', {
    businessId: shop,
    items: [{ productId: item, qty: 4 }],
    fulfilment: 'delivery',
    addressId,
    clientKey: randomUUID(),
    paymentMethod: 'cash',
    ...extra,
  });
const adminClient = async (role: string, who = `${role}-test`) =>
  (await createAdmin(deps, role, who)).signIn(app);
const codeOf = async (sent: PromiseLike<{ body: { error?: { code: string } } }>) =>
  (await sent).body.error?.code ?? 'none';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('12:00') });
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  shop = (await Business.findOne({ name: /Swahili/ }))!.id;
  item = (await Product.findOne({ name: 'Beef Samosa ×3' }))!.id;
  addressId = (await Address.findOne())!.id;
  amina = await signIn(app, '0712345678');
  hassan = await signIn(app, '0722000002', 'Hassan');
  await hassan.call('post', '/v1/me/role', { role: 'business' }).expect(200);
  await setHours({ week: eightToTen, takesScheduled: false }).expect(200);
  return () => vi.useRealTimers();
});

describe('a shop with hours', () => {
  it('is open during them, closing soon near the end, and closed after, with nobody doing anything', async () => {
    expect(await store()).toMatchObject({ openNow: true, status: 'open', opens: null });
    expect((await store()).hours).toMatchObject({ closes: { inDays: 0, time: '22:00' } });
    await go('21:45');
    expect(await store()).toMatchObject({ openNow: true, status: 'closing_soon' });
    await order().expect(201);
    await go('22:00');
    expect(await store()).toMatchObject({
      openNow: false,
      status: 'closed',
      opens: { inDays: 1, day: 3, time: '08:00' },
    });
    const { body } = await order().expect(409);
    expect(body.error).toMatchObject({
      code: 'CLOSED',
      message: 'Swahili Bites Restaurant is closed. It opens tomorrow at 08:00.',
    });
    await go('07:59', '2026-12-23');
    expect(await codeOf(order())).toBe('CLOSED');
    await go('08:00', '2026-12-23');
    expect((await store()).status).toBe('open');
    await order().expect(201);
  });

  it('is closed on the days it chose, and says which day it opens', async () => {
    await setHours({ week: eightToTen.filter((d) => d.day !== 2 && d.day !== 3) }).expect(200);
    const { opens } = await store();
    expect(opens).toMatchObject({ inDays: 2, day: 4, time: '08:00' });
    expect((await order()).body.error.message).toContain('It opens on Thu 24 Dec at 08:00.');
  });

  it('closes for a break and opens again after it', async () => {
    const split = everyDay({ from: '08:00', to: '13:00' }, { from: '15:00', to: '22:00' });
    await setHours({ week: split }).expect(200);
    await go('13:30');
    expect(await store()).toMatchObject({ status: 'closed', opens: { inDays: 0, time: '15:00' } });
    expect(await codeOf(order())).toBe('CLOSED');
    await go('15:00');
    await order().expect(201);
  });

  it('can stay open past midnight, also into a day it is closed', async () => {
    await setHours({ week: [{ day: 2, periods: [{ from: '18:00', to: '02:00' }] }] }).expect(200);
    await go('01:30', '2026-12-23');
    expect((await store()).hours).toMatchObject({
      status: 'closing_soon',
      closes: { inDays: 0, time: '02:00' },
    });
    await go('02:00', '2026-12-23');
    expect((await store()).opens).toMatchObject({ inDays: 6, time: '18:00' });
  });

  it('never closes when it is open day and night', async () => {
    await setHours({ week: everyDay({ from: '00:00', to: '00:00' }) }).expect(200);
    await go('23:59');
    expect((await store()).hours).toMatchObject({ status: 'open', closes: null, changesAt: null });
  });

  it('has its own hours on a holiday, or none', async () => {
    const specialDays = [
      { date: '2026-12-25', name: 'Christmas', periods: [] },
      { date: '2026-12-26', name: 'Boxing Day', periods: [{ from: '10:00', to: '14:00' }] },
    ];
    await setHours({ specialDays }).expect(200);
    await go('12:00', '2026-12-25');
    expect(await store()).toMatchObject({ status: 'closed', opens: { inDays: 1, time: '10:00' } });
    expect((await store()).hours).toMatchObject({ cause: 'special_day', note: 'Christmas' });
    expect(await codeOf(order())).toBe('CLOSED');
    await go('09:00', '2026-12-26');
    expect((await store()).status).toBe('closed');
    await go('13:00', '2026-12-26');
    expect((await store()).status).toBe('open');
    await go('15:00', '2026-12-26');
    expect((await store()).opens).toMatchObject({ inDays: 1, time: '08:00' });
  });

  it('refuses times that make no sense', async () => {
    const bad = async (periods: object[]) => (await setHours({ week: [{ day: 1, periods }] })).status;
    expect(await bad([{ from: '08:00', to: '08:00' }])).toBe(400);
    expect(
      await bad([
        { from: '08:00', to: '13:00' },
        { from: '12:00', to: '18:00' },
      ]),
    ).toBe(400);
    expect(await bad([{ from: '8am', to: '18:00' }])).toBe(400);
    expect(await bad([])).toBe(400);
  });

  it('lets each branch keep its own', async () => {
    const other = (await Business.findOne({ name: { $ne: 'x' }, id: { $ne: shop } }))!;
    await Business.updateOne(
      { id: other.id },
      { $set: { parentId: shop, opensAt: '06:00', closesAt: '11:00' } },
    );
    const { body } = await request(app).get(`/v1/catalog/businesses/${other.id}`).expect(200);
    expect([body.status, (await store()).status]).toEqual(['closed', 'open']);
  });
});

describe('closing by hand', () => {
  it('pauses for a while and starts again by itself', async () => {
    await hassan
      .call('post', '/v1/business/pause', { kind: 'paused', minutes: 30, note: 'Too many orders' })
      .expect(200);
    expect(await store()).toMatchObject({ status: 'paused', openNow: false, opens: { time: '12:30' } });
    expect((await store()).hours.note).toBe('Too many orders');
    expect(await codeOf(order())).toBe('PAUSED');
    await go('12:30');
    expect((await store()).status).toBe('open');
    await order().expect(201);
  });

  it('stays closed until somebody opens it, whatever the hours say', async () => {
    await hassan.call('post', '/v1/business/pause', { kind: 'emergency' }).expect(200);
    await go('12:00', '2026-12-29');
    const seen = await store();
    // Customers aren't told that something went wrong there.
    expect([seen.status, seen.opens, seen.hours.cause]).toEqual(['closed', null, 'closed']);
    expect((await mine()).hours.pause).toMatchObject({ kind: 'emergency', until: null });
    expect(await codeOf(order())).toBe('CLOSED');
    await hassan.call('post', '/v1/business/reopen', {}).expect(200);
    await order().expect(201);
  });

  it('closes for the rest of the day', async () => {
    await hassan.call('post', '/v1/business/pause', { kind: 'closed', untilNextOpening: true }).expect(200);
    expect((await store()).opens).toMatchObject({ inDays: 1, time: '08:00' });
    await go('08:00', '2026-12-23');
    expect((await store()).status).toBe('open');
  });

  it('opens early or on a closed day, only for as long as was asked', async () => {
    await go('06:30');
    expect((await store()).status).toBe('closed');
    // Without a time it only ends a pause; the hours still count.
    await hassan.call('post', '/v1/business/reopen', {}).expect(200);
    expect((await store()).status).toBe('closed');
    await hassan.call('post', '/v1/business/reopen', { minutes: 30 }).expect(200);
    await order().expect(201);
    await go('07:01');
    expect(await codeOf(order())).toBe('CLOSED');
    expect(await codeOf(hassan.call('post', '/v1/business/reopen', { minutes: 1000 }))).toBe('TOO_LONG');
  });

  it('still works from an app that only knows on and off', async () => {
    await hassan.call('post', '/v1/business/open', { open: false }).expect(200);
    expect((await store()).openNow).toBe(false);
    await hassan.call('post', '/v1/business/open', { open: true }).expect(200);
    expect((await store()).openNow).toBe(true);
  });

  it('keeps its week when an app that knows one pair of times saves something else', async () => {
    await setHours({
      week: everyDay({ from: '08:00', to: '13:00' }, { from: '15:00', to: '22:00' }),
    }).expect(200);
    const old = { opensAt: '08:00', closesAt: '22:00' };
    expect(await store()).toMatchObject(old);
    expect(await mine()).toMatchObject(old);
    const save = (body: object) => hassan.call('patch', '/v1/business/me', body);
    await save({ ...old, landmark: 'Opposite City Mall' }).expect(200);
    await go('14:00');
    expect((await store()).openNow).toBe(false);
    // Changing them there means every day, as it always did in that app.
    await save({ opensAt: '09:00', closesAt: '21:00' }).expect(200);
    expect((await store()).openNow).toBe(true);
    await save({ opensAt: '21:00' }).expect(400);
  });

  it('is for owners and managers', async () => {
    const cashier = await signIn(app, '0733000077', 'Cashier');
    await joinStaff(cashier, shop, 'cashier');
    for (const [method, path, body] of [
      ['put', 'hours', { week: eightToTen }],
      ['post', 'pause', { kind: 'paused' }],
      ['post', 'reopen', {}],
      ['post', 'open', { open: true }],
    ] as const)
      await cashier.call(method, `/v1/business/${path}`, body).expect(403);
    for (const path of ['pause', 'reopen'])
      await amina.call('post', `/v1/business/${path}`, { kind: 'paused' }).expect(403);
  });
});

describe('a shop that KIOSK suspended', () => {
  it('takes nothing, and nobody at the shop can open it', async () => {
    const operations = await adminClient('operations');
    await operations
      .post(`/v1/admin/businesses/${shop}/status`, { status: 'suspended', reason: 'Complaints about food' })
      .expect(200);
    expect(await codeOf(order())).toBe('NOT_FOUND');
    for (const [path, body] of [
      ['reopen', { minutes: 60 }],
      ['open', { open: true }],
      ['pause', { kind: 'paused', minutes: 5 }],
    ] as const)
      expect(await codeOf(hassan.call('post', `/v1/business/${path}`, body))).toBe('NOT_ACTIVE');
    expect(await codeOf(setHours({ week: eightToTen }))).toBe('NOT_ACTIVE');
    expect((await mine()).hours).toMatchObject({ status: 'suspended', accepting: false });
    await operations
      .post(`/v1/admin/businesses/${shop}/status`, { status: 'active', reason: 'Checked again, all fine' })
      .expect(200);
    await hassan.call('post', '/v1/business/reopen', {}).expect(200);
    await order().expect(201);
  });
});

describe('ordering near closing time', () => {
  it('is refused when the basket was priced before and sent after', async () => {
    await go('21:59');
    const basket = {
      businessId: shop,
      items: [{ productId: item, qty: 4 }],
      fulfilment: 'delivery',
      addressId,
    };
    const { body: priced } = await amina.call('post', '/v1/customer/orders/quote', basket).expect(200);
    await go('22:00');
    expect(await codeOf(order({ expectedTotal: priced.total }))).toBe('CLOSED');
    expect(await Order.count({})).toBe(0);
  });

  it('looks again while the order is written, so a shop that closes meanwhile gets nothing', async () => {
    const stock = (await Product.findById(item).orFail()).stock;
    await go('21:59');
    // The first look is a minute before closing. The clock passes ten while the order is being priced.
    const find = Business.findOne.bind(Business);
    let looks = 0;
    const look = vi.spyOn(Business, 'findOne').mockImplementation((...asked) => {
      if (Object.keys(asked[0] ?? {}).join() === 'id' && ++looks === 1) vi.setSystemTime(at('22:00'));
      return find(...asked);
    });
    expect(await codeOf(order())).toBe('CLOSED');
    look.mockRestore();
    expect(looks).toBe(1);
    expect(await Order.count({})).toBe(0);
    expect((await Product.findById(item).orFail()).stock).toBe(stock);
  });

  it('goes by the server’s clock, and takes no word for it from the app', async () => {
    await go('23:00');
    for (const extra of [
      { openNow: true },
      { status: 'open' },
      { createdAt: at('12:00').toISOString() },
      { now: at('12:00').toISOString() },
    ])
      expect(await codeOf(order(extra))).toBe('CLOSED');
    const sent = order()
      .set('Date', at('12:00').toUTCString())
      .set('X-Client-Time', at('12:00').toISOString());
    expect(await codeOf(sent)).toBe('CLOSED');
    expect(await Order.count({})).toBe(0);
  });

  it('makes one order when the same checkout arrives twice, also when the second is late', async () => {
    const clientKey = randomUUID();
    const [a, b] = await Promise.all([order({ clientKey }), order({ clientKey })]);
    expect(a.body.id).toBe(b.body.id);
    await go('22:30');
    // The order exists. Asking again is not a new one.
    expect((await order({ clientKey }).expect(201)).body.id).toBe(a.body.id);
    expect(await Order.count({})).toBe(1);
  });

  it('asks for no money once the shop is closed', async () => {
    const { body } = await order({ paymentMethod: 'mpesa' }).expect(201);
    await go('22:00');
    const pay = () => amina.call('post', '/v1/payments/start', { orderId: body.id, phone: '0712345678' });
    expect(await codeOf(pay())).toBe('CLOSED');
    expect(await codeOf(amina.call('post', `/v1/payments/${body.id}/cash`))).toBe('CLOSED');
    expect(await Payment.count({})).toBe(0);
    expect(await Order.findById(body.id)).toMatchObject({ paymentStatus: 'unpaid', paymentMethod: 'mpesa' });
  });

  it('leaves orders the shop already has alone', async () => {
    const { body } = await order().expect(201);
    const move = (status: string, extra: object = {}) =>
      hassan.call('post', `/v1/business/orders/${body.id}/status`, { status, ...extra }).expect(200);
    await move('accepted');
    await hassan.call('post', '/v1/business/pause', { kind: 'closed' }).expect(200);
    await go('22:30');
    await move('preparing');
    await closeUnanswered(deps);
    await move('ready', { deliveryMode: 'own_staff' });
    await move('on_the_way');
    expect((await Order.findById(body.id).orFail()).status).toBe('on_the_way');
  });
});

describe('orders for later', () => {
  const tomorrow = { scheduledFor: at('10:00', '2026-12-23').toISOString() };
  it('are taken only by shops that switched them on, open or closed', async () => {
    expect((await store()).hours).toMatchObject({ takesScheduled: false, bookable: [] });
    expect(await codeOf(order(tomorrow))).toBe('NO_SCHEDULING');
    await go('23:00');
    expect(await codeOf(order(tomorrow))).toBe('CLOSED');
    await setHours({ takesScheduled: true }).expect(200);
    expect((await store()).hours.bookable[0]).toEqual({
      from: at('08:00', '2026-12-23').toISOString(),
      to: at('22:00', '2026-12-23').toISOString(),
      offset: 180,
    });
    await order(tomorrow).expect(201);
    expect(await codeOf(order())).toBe('CLOSED');
    expect(await codeOf(order({ scheduledFor: at('23:30', '2026-12-23').toISOString() }))).toBe('CLOSED');
  });
  it('stop too while somebody at the shop has closed it, however they closed it', async () => {
    await setHours({ takesScheduled: true }).expect(200);
    for (const kind of ['paused', 'closed', 'emergency'])
      for (const length of [{ minutes: 15 }, { untilNextOpening: true }, {}]) {
        await hassan.call('post', '/v1/business/pause', { kind, ...length }).expect(200);
        const code = kind === 'paused' ? 'PAUSED' : 'CLOSED';
        expect(await codeOf(order())).toBe(code);
        expect(await codeOf(order(tomorrow))).toBe(code);
        expect(await store()).toMatchObject({
          openNow: false,
          hours: { takesScheduled: false, bookable: [] },
        });
      }
    await hassan.call('post', '/v1/business/reopen', {}).expect(200);
    await order(tomorrow).expect(201);
  });
  it('are off in every shop until its owner switches them on', async () => {
    // This one said no itself, before the test.
    expect((await Business.find({ takesScheduled: true })).map((b) => b.name)).toEqual([]);
  });
  it('stop everywhere when KIOSK switches them off', async () => {
    await setHours({ takesScheduled: true }).expect(200);
    const value = openingConfig.parse({ scheduledOrders: false });
    await ConfigVersion.create({ key: 'opening', value, effectiveFrom: new Date(), by: 'test' });
    expect(await codeOf(order(tomorrow))).toBe('NO_SCHEDULING');
  });
});

describe('time zones', () => {
  const rules = openingConfig.parse({});
  const place = (timezone: string, periods = [{ from: '08:00', to: '18:00' }]): BusinessDoc =>
    ({
      country: 'KE',
      timezone,
      status: 'active',
      open: true,
      takesScheduled: true,
      opensAt: '08:00',
      closesAt: '18:00',
      week: everyDay(...periods),
      specialDays: [],
    }) as unknown as BusinessDoc;
  const state = (shop: BusinessDoc, utc: string): OpenState =>
    availabilityOf(shop, rules, new Date(utc)).status;

  it('follow the shop, not the server or the country', () => {
    expect(state(place('Africa/Nairobi'), '2026-12-22T05:00:00Z')).toBe('open');
    expect(state(place('Africa/Lagos'), '2026-12-22T05:00:00Z')).toBe('closed');
    expect(state(place('Africa/Lagos'), '2026-12-22T07:00:00Z')).toBe('open');
    // The date there counts for special days.
    const samoa = { ...place('Pacific/Apia'), specialDays: [{ date: '2026-12-23', name: '', periods: [] }] };
    expect(state(samoa, '2026-12-22T20:00:00Z')).toBe('closed');
  });

  it('keep the same time on the wall when the clocks change', () => {
    const shop = place('America/New_York');
    // Spring forward on 8 March 2026, back on 1 November.
    expect(state(shop, '2026-03-07T12:59:00Z')).toBe('closed');
    expect(state(shop, '2026-03-07T13:00:00Z')).toBe('open');
    expect(state(shop, '2026-03-08T11:59:00Z')).toBe('closed');
    expect(state(shop, '2026-03-08T12:00:00Z')).toBe('open');
    expect(state(shop, '2026-11-01T12:59:00Z')).toBe('closed');
    expect(state(shop, '2026-11-01T13:00:00Z')).toBe('open');
    const before = availabilityOf(shop, rules, new Date('2026-03-07T23:30:00Z'));
    expect(before.opens).toMatchObject({ at: '2026-03-08T12:00:00.000Z', time: '08:00', inDays: 1 });
  });

  it('cope with a time that is skipped and one that comes twice', () => {
    const early = place('America/New_York', [{ from: '02:30', to: '05:00' }]);
    // 02:30 doesn't exist that night, so it opens as the clocks land on 03:30.
    expect(state(early, '2026-03-08T07:15:00Z')).toBe('closed');
    expect(state(early, '2026-03-08T07:30:00Z')).toBe('open');
    const night = place('America/New_York', [{ from: '01:30', to: '05:00' }]);
    expect(state(night, '2026-11-01T05:29:00Z')).toBe('closed');
    expect(state(night, '2026-11-01T05:30:00Z')).toBe('open');
    expect(isOpenAt(night, new Date('2026-11-01T06:30:00Z'), new Date('2026-11-01T06:30:00Z'))).toBe(true);
  });

  it('tell the app how far ahead the shop is, so it shows the shop’s time', () => {
    const [first] = hoursForCustomer(
      place('America/New_York'),
      rules,
      new Date('2026-03-07T23:30:00Z'),
    ).bookable;
    expect(first).toEqual({
      from: '2026-03-08T12:00:00.000Z',
      to: '2026-03-08T22:00:00.000Z',
      offset: -240,
    });
  });

  it('are set by KIOSK, with a reason, and written down', async () => {
    const operations = await adminClient('operations');
    const send = (body: object, who = operations) => who.post(`/v1/admin/businesses/${shop}/timezone`, body);
    await send({ timezone: 'Mars/Olympus', reason: 'The shop moved' }).expect(400);
    await send({ timezone: 'Africa/Lagos', reason: 'The shop moved' }).expect(200);
    const seen = (await store()).hours; // 10:00 there
    expect(seen).toMatchObject({ status: 'open', closes: { at: '2026-12-22T21:00:00.000Z', time: '22:00' } });
    const support = await adminClient('support');
    await send({ timezone: 'Africa/Nairobi', reason: 'Because I can' }, support).expect(403);
    expect(await AuditLog.count({ reason: 'The shop moved' })).toBe(1);
  });
});

describe('what staff see', () => {
  it('is the same answer customers get, and who changed what', async () => {
    const operations = await adminClient('operations');
    const listed = async (view: string) =>
      (await operations.get(`/v1/admin/businesses?view=${view}`).expect(200)).body.rows.map(
        (r: { id: string }) => r.id,
      );
    expect(await listed('open')).toContain(shop);
    vi.setSystemTime(at('12:05'));
    await hassan.call('post', '/v1/business/pause', { kind: 'closed', note: 'Family matter' }).expect(200);
    expect(await listed('open')).not.toContain(shop);
    expect(await listed('closed')).toContain(shop);
    expect(await listed('long_paused')).not.toContain(shop);
    const { body } = await operations.get(`/v1/admin/businesses/${shop}`).expect(200);
    expect(body.hours).toMatchObject({ status: 'closed', timezone: 'Africa/Nairobi' });
    expect(body.hourChanges[0]).toMatchObject({
      kind: 'paused',
      by: 'Hassan Said',
      before: 'Follows its hours',
      after: 'Closed for now until it is opened again: Family matter',
    });
    vi.setSystemTime(at('12:06', '2026-12-25'));
    const later = await adminClient('operations', 'later');
    const rows = (await later.get('/v1/admin/businesses?view=long_paused').expect(200)).body.rows;
    expect(rows.map((r: { id: string }) => r.id)).toContain(shop);
  });

  it('finds a shop that is open with nobody answering', async () => {
    const operations = await adminClient('operations');
    const quiet = async () =>
      (await operations.get('/v1/admin/businesses?view=not_answering').expect(200)).body.rows.length;
    for (let i = 0; i < 3; i++) await order().expect(201);
    expect(await quiet()).toBe(0);
    vi.setSystemTime(at('12:20'));
    expect(await quiet()).toBe(1);
  });

  it('keeps every change for good', async () => {
    const changes = await ShopHourChange.find({ businessId: shop });
    expect(changes.length).toBeGreaterThan(0);
    await expect(ShopHourChange.deleteMany({})).rejects.toThrow(/can’t be/);
  });
});
