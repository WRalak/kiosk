import { randomUUID } from 'node:crypto';
import { ADMIN_ACCESS, ADMIN_ROLES } from '@kiosk/shared-types';
import type { AdminNow } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { rows, type DocOf } from '../src/database/model';
import { transaction } from '../src/db';
import { AdminUser, AuditLog } from '../src/models/admin';
import { Case } from '../src/models/care';
import { Address } from '../src/models/commerce';
import { Job, LocationPing } from '../src/models/delivery';
import { Payout } from '../src/models/finance';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Payment, Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { calendar, financeNow } from '../src/services/boards';
import { post } from '../src/services/ledger';
import { completeOrder } from '../src/services/orders';
import { createOrder, createAdmin, signIn, testDeps, type Client, type TestDeps } from './helpers';

const MINUTE = 60_000;
type Role = Parameters<typeof createAdmin>[1];
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
let kevin: DocOf<typeof Rider>;
const signedIn = new Map<Role, ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>();
/** One person for each role, signed in once. */
const staff = async (role: Role) => {
  if (!signedIn.has(role)) signedIn.set(role, (await createAdmin(deps, role)).signIn(app));
  return signedIn.get(role)!;
};
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

beforeEach(async () => {
  signedIn.clear();
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  await AdminUser.deleteMany({});
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  kevin = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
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
/** The model never lets these two be changed, so that nothing in the product can either. */
const backdate = (table: 'orders' | 'jobs' | 'payments', id: string, at: Date) =>
  rows(sql`update ${sql.identifier(table)} set created_at = ${at.toISOString()}::timestamptz,
    updated_at = ${at.toISOString()}::timestamptz where id = ${id}`);
const trip = (orderId: string) => ({
  businessId: shop.id,
  pickup: { type: 'Point' as const, coordinates: [39.7, -4] },
  estate: 'Nyali',
  drops: [
    {
      orderId,
      estate: 'Nyali',
      location: { type: 'Point' as const, coordinates: [39.71, -4.01] },
      collectCash: 0,
      items: 1,
      status: 'waiting' as const,
    },
  ],
  distanceKm: 2,
  earnings: 75,
});
/** On the road with this order, last seen in the middle of nowhere in particular. */
const ride = async (order: { id: string }, seen = new Date()) => {
  await Order.updateOne(
    { id: order.id },
    { $set: { status: 'on_the_way', deliveryMode: 'kiosk_rider', riderId: kevin.id } },
  );
  await Rider.updateOne(
    { id: kevin.id },
    {
      $set: {
        status: 'on_delivery',
        lastLocation: { type: 'Point', coordinates: [39.75, -4.05] },
        lastSeenAt: seen,
      },
    },
  );
  return Job.create({ ...trip(order.id), riderId: kevin.id, status: 'picked_up', acceptedAt: ago(30) });
};
const now = async (role: Role = 'super_admin') =>
  (await (await staff(role)).get('/v1/admin/now').expect(200)).body as AdminNow;
const kinds = (n: AdminNow) => n.problems.map((p) => p.key.split(':')[0]);

describe('the figures of this moment', () => {
  it('counts them from the records', async () => {
    const boss = await staff('super_admin');
    const read = async () => (await boss.get('/v1/admin/now').expect(200)).body as AdminNow;
    const before = (await read()).figures;
    const order = await place();
    const mpesa = await place({ paymentMethod: 'mpesa' });
    await Rider.updateMany({}, { $set: { status: 'offline' } });
    await ride(order);
    const { figures, orders } = await read();
    expect(figures).toMatchObject({
      ordersToday: before.ordersToday! + 2,
      activeDeliveries: before.activeDeliveries! + 1,
      // The unpaid one isn't waiting for the shop, which can't see it yet.
      pendingOrders: before.pendingOrders!,
      ridersOnline: 1,
      ridersAvailable: 0,
      gmvToday: before.gmvToday! + order.subtotal + mpesa.subtotal,
    });
    expect(figures.customersActive).toBeGreaterThan(0);
    expect(orders!.map((o) => o.id)).toContain(order.id);
    expect(JSON.stringify(orders)).not.toMatch(/Amina|deliveryPin|pin/i);
    await Business.updateMany({}, { $set: { open: false } });
    expect((await read()).figures.businessesOpen).toBe(0);
  });

  it('opens a list with as many records as the figure says', async () => {
    const order = await place();
    await place({ paymentMethod: 'mpesa' });
    await Payment.create({
      orderId: order.id,
      phone: '254712345678',
      amount: order.total,
      checkoutRequestId: randomUUID(),
      status: 'failed',
    });
    const boss = await staff('super_admin');
    const { figures } = await now();
    for (const [figure, list] of [
      ['ordersToday', '/orders?view=today'],
      ['pendingOrders', '/orders?view=pending'],
      ['ridersOnline', '/riders?view=working'],
      ['ridersAvailable', '/riders?view=online'],
      ['businessesOpen', '/businesses?view=open'],
      ['customersActive', '/customers?view=active'],
      ['failedPayments', '/transactions?view=failed_today'],
    ] as const)
      expect((await boss.get(`/v1/admin${list}`).expect(200)).body.total, list).toBe(figures[figure]);
  });

  it('gives nobody a figure, an order or a problem they may not see', async () => {
    const order = await place();
    await backdate('orders', order.id, ago(40));
    const checking = await now('verification');
    expect(checking.figures).toMatchObject({ ordersToday: null, revenueToday: null, customersActive: null });
    expect(checking.figures.businessesOpen).not.toBeNull();
    expect(checking.orders).toBeNull();
    expect(checking.problems).toEqual([]);
    const analyst = await now('analyst');
    expect(analyst.figures.ordersToday).toBeGreaterThan(0);
    expect(analyst.orders).toBeNull();
    expect(analyst.problems).toEqual([]);
  });

  it('opens each dashboard only to the roles that have its section', async () => {
    const need = {
      '/boards/finance': 'finance',
      '/boards/businesses': 'businesses',
      '/boards/riders': 'riders',
      '/boards/customers': 'customers',
      '/boards/sales': 'growth',
      '/security': 'audit',
      [`/riders/${kevin.id}/now`]: 'riders',
    } as const;
    for (const role of ADMIN_ROLES) {
      const who = await staff(role);
      const may = ADMIN_ACCESS[role];
      for (const [path, section] of Object.entries(need)) {
        // Whoever studies growth gets the totals of these three, without the names.
        const totals = /customers|businesses|boards.riders/.test(path) && may.includes('growth');
        await who.get(`/v1/admin${path}`).expect(may.includes(section) || totals ? 200 : 403);
      }
    }
    expect(await AuditLog.count({ outcome: 'denied' })).toBeGreaterThan(5);
    await (await staff('super_admin')).get('/v1/admin/boards/riders?days=4000').expect(400);
  });
});

describe('what needs a person', () => {
  it('names the order nobody answered, the one without a rider and the one that is late', async () => {
    const [ignored, unclaimed, late] = [await place(), await place(), await place()];
    await Order.updateOne({ id: unclaimed.id }, { $set: { status: 'ready', deliveryMode: 'kiosk_rider' } });
    const job = await Job.create(trip(unclaimed.id));
    await ride(late);
    expect(kinds(await now())).toEqual([]);
    await backdate('orders', ignored.id, ago(20));
    await backdate('jobs', job.id, ago(20));
    await backdate('orders', late.id, ago(90));
    const { problems } = await now();
    const of = (key: string) => problems.find((p) => p.key.startsWith(key));
    expect(of('ignored')).toMatchObject({ subject: { kind: 'order', id: ignored.id }, section: 'orders' });
    expect(of('no-rider')).toMatchObject({ level: 'critical', subject: { id: unclaimed.id } });
    expect(of('late')).toMatchObject({ level: 'warning', subject: { id: late.id } });
    expect(problems[0]!.level).toBe('critical');
  });

  it('tells a rider who has stopped from one who is moving, waiting at a door or out of signal', async () => {
    const job = await ride(await place());
    const ping = (minutes: number, lng: number) =>
      LocationPing.create({
        riderId: kevin.id,
        jobId: job.id,
        location: { type: 'Point', coordinates: [lng, -4.05] },
        at: ago(minutes),
      });
    await ping(11, 39.75);
    await ping(1, 39.7501);
    const stopped = (await now()).problems.find((p) => p.key.startsWith('still'));
    expect(stopped).toMatchObject({ subject: { kind: 'rider', id: kevin.id }, section: 'riders' });
    // At the customer's door.
    await Rider.updateOne(
      { id: kevin.id },
      { $set: { lastLocation: { type: 'Point', coordinates: [39.71, -4.01] } } },
    );
    expect(kinds(await now())).not.toContain('still');
    await Rider.updateOne(
      { id: kevin.id },
      { $set: { lastLocation: { type: 'Point', coordinates: [39.76, -4.05] } } },
    );
    await ping(5, 39.76);
    expect(kinds(await now())).not.toContain('still');
    await Rider.updateOne({ id: kevin.id }, { $set: { lastSeenAt: ago(9) } });
    expect(kinds(await now())).toContain('silent');
  });

  it('lists money that needs someone, and never test money', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    const pay = (extra: object) =>
      Payment.create({
        orderId: order.id,
        phone: '254712345678',
        amount: order.total,
        checkoutRequestId: randomUUID(),
        status: 'failed',
        ...extra,
      });
    await Order.updateOne({ id: order.id }, { $set: { paymentStatus: 'failed' } });
    await pay({ simulated: true });
    expect(kinds(await now())).toEqual([]);
    await pay({});
    const waiting = await pay({ status: 'pending', orderId: (await place()).id });
    await backdate('payments', waiting.id, ago(6));
    await Refund.create({ orderId: order.id, amount: 100, reason: 'Cold food' });
    await Payout.create({
      payeeType: 'rider',
      payeeId: kevin.id,
      periodTo: new Date(),
      gross: 300,
      net: 300,
      channel: 'b2c',
      destination: '254701772013',
      preparedBy: 'system:test',
      status: 'failed',
    });
    const found = await now('finance');
    expect(kinds(found).sort()).toEqual(['payout', 'refund', 'stuck', 'unpaid']);
    expect(JSON.stringify(found)).not.toContain('254701772013');
    // Each opens its own record.
    const money = await staff('finance');
    for (const kind of ['payout', 'refund'] as const) {
      const { subject } = found.problems.find((p) => p.key.startsWith(kind))!;
      const { rows } = (await money.get(`/v1/admin/${kind}s?q=${subject!.id}`).expect(200)).body;
      expect(rows.map((r: { id: string }) => r.id)).toEqual([subject!.id]);
    }
    expect(kinds(await now('support')).sort()).toEqual(['refund']);
  });

  it('puts a case about a shop as a question, not a verdict', async () => {
    await Case.create({
      number: 'CASE-1',
      kind: 'fraud',
      title: 'Same Till twice',
      summary: 'Look at it',
      subjectKind: 'business',
      subjectId: shop.id,
      openedBy: 'someone@kiosk.test',
    });
    expect((await now()).problems.find((p) => p.key.startsWith('case'))!.detail).toMatch(/Nothing is proved/);
  });

  it('doesn’t blame a shop for customers who changed their mind or never paid', async () => {
    const boss = await staff('operations');
    const ids = await Promise.all(Array.from({ length: 6 }, () => place()));
    const end = (closeReason: string) =>
      Order.updateMany({ id: { $in: ids.map((o) => o.id) } }, { $set: { status: 'cancelled', closeReason } });
    const cancels = async () =>
      (await boss.get('/v1/admin/boards/businesses').expect(200)).body.cancels as { id: string }[];
    await end('Cancelled by customer');
    expect(await cancels()).toEqual([]);
    await end('Not paid in time');
    expect(await cancels()).toEqual([]);
    expect(kinds(await now())).not.toContain('signal');
    await end('Out of stock');
    expect(await cancels()).toEqual([{ id: shop.id, name: shop.name, orders: 6, cancelled: 6 }]);
    expect(kinds(await now())).toContain('signal');
  });
});

describe('dashboards', () => {
  it('keeps what KIOSK earned apart from what belongs to shops and riders', async () => {
    const order = await place();
    await ride(order);
    await transaction((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
    const { body } = await (await staff('finance')).get('/v1/admin/boards/finance').expect(200);
    expect(body.gmv.today).toBe(order.subtotal);
    expect(body.own.commission.today).toBe(60);
    expect(body.own.serviceFees.today).toBe(order.serviceFee);
    expect(body.collected.find((c: { key: string }) => c.key === 'cash').amounts.today).toBe(order.total);
    expect(body.collected.find((c: { key: string }) => c.key === 'mpesa').amounts.today).toBe(0);
    expect(body.owed.businesses).toBe(order.subtotal - 60);
    expect(body.checks.balanced).toBe(true);
    for (const key of ['today', 'week', 'month']) {
      const o = body.own;
      expect(
        o.commission[key] +
          o.serviceFees[key] +
          o.otherIncome[key] +
          o.deliveryMargin[key] -
          o.processing[key] -
          o.givenAway[key],
      ).toBe(o.netRevenue[key]);
      expect(o.deliveryFees[key] - o.riderPay[key]).toBe(o.deliveryMargin[key]);
      expect(o.netRevenue[key] - o.expenses[key]).toBe(o.result[key]);
    }
    // Test money stays out.
    await transaction((session) =>
      post(
        [
          {
            key: 'test-money',
            type: 'customer_payment',
            debit: 'mpesa',
            credit: 'customer_deposits',
            amount: 9999,
            reference: 'Test',
            simulated: true,
          },
        ],
        'system:test',
        session,
      ),
    );
    expect((await financeNow()).collected.find((c) => c.key === 'mpesa')!.amounts.month).toBe(0);
  });

  it('starts the day, the week and the month on the country’s clock', () => {
    // Thursday 1 January 2026, 00:30 in Nairobi, still 2025 in London.
    const { today, week, month } = calendar(new Date('2025-12-31T21:30:00Z'));
    expect(today.from.toISOString()).toBe('2025-12-31T21:00:00.000Z');
    expect(month.from.toISOString()).toBe('2025-12-31T21:00:00.000Z');
    expect(week.from.toISOString()).toBe('2025-12-28T21:00:00.000Z');
  });

  it('shows shops, riders, customers and places as they are', async () => {
    const order = await place();
    const failed = await place();
    await ride(order);
    await transaction((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
    await Order.updateOne(
      { id: failed.id },
      { $set: { status: 'cancelled', failReason: 'no_answer', riderId: kevin.id } },
    );
    const boss = await staff('super_admin');
    const board = async (name: string) =>
      (await boss.get(`/v1/admin/boards/${name}?days=7`).expect(200)).body;
    const shops = await board('businesses');
    expect(shops.verified).toBe(shops.open + shops.closed);
    expect(shops.best).toContainEqual(expect.objectContaining({ id: shop.id, sales: order.subtotal }));
    const riders = await board('riders');
    expect(riders).toMatchObject({ failedToday: 1, deliveredToday: 1 });
    expect(riders.riders).toContainEqual(
      expect.objectContaining({ id: kevin.id, delivered: 1, failed: 1, late: 0 }),
    );
    const customers = await board('customers');
    expect(customers).toMatchObject({ days: 7, orderingToday: 1, cancelled: 1, before: 0, kept: 0 });
    expect(customers.byDay).toHaveLength(7);
    expect(customers.byDay.at(-1)).toMatchObject({ ordering: 1 });
    await backdate('orders', failed.id, ago(8 * 24 * 60));
    await createOrder(shop.id, failed.customerId, {
      status: 'delivered',
      createdAt: ago(8 * 24 * 60),
    });
    expect(await board('customers')).toMatchObject({ before: 1, kept: 1 });
    const sales = await board('sales');
    expect(sales.byDay.at(-1)).toMatchObject({ orders: 1, delivered: 1, gmv: order.subtotal });
    expect(sales.places[0]).toMatchObject({ estate: order.address!.estate, delivered: 1 });
    expect(JSON.stringify([customers, sales])).not.toMatch(/Amina/);
  });

  it('opens one rider with a masked phone, their trip and an honest distance', async () => {
    const order = await place();
    await ride(order);
    const ops = await staff('rider_ops');
    const read = async () => (await ops.get(`/v1/admin/riders/${kevin.id}/now`).expect(200)).body;
    const rider = await read();
    expect(rider.phone).toMatch(/[•*]/);
    expect(rider.current).toMatchObject({ order: order.number, destination: 'Nyali', late: false, more: 0 });
    expect(rider.current.kmLeft).toBeGreaterThan(1);
    expect((await ops.get(`/v1/admin/orders/${order.id}`)).status).toBe(200);
    await Rider.updateOne({ id: kevin.id }, { $set: { lastSeenAt: ago(9) } });
    expect((await read()).current.kmLeft).toBeNull();
    await transaction((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
    await Job.updateMany({}, { $set: { status: 'completed', finishedAt: new Date() } });
    expect(await read()).toMatchObject({ current: null, previous: { to: 'Nyali', earnings: 75 } });
  });

  it('says what it can’t measure instead of calling it well', async () => {
    const boss = await staff('super_admin');
    const { board } = (await boss.get('/v1/admin/health').expect(200)).body as {
      board: { name: string; state: string; detail: string }[];
    };
    const line = (name: string) => board.find((b) => b.name === name)!;
    expect(line('Database').state).toBe('ok');
    expect(line('Redis').state).toBe('off');
    expect(line('M-Pesa').state).toBe('off');
    expect(line('Backups').state).toBe('off');
    expect(line('Server').detail).toMatch(/Memory \d+%/);
  });

  it('shows who is locked out and what was refused, without a secret in it', async () => {
    await createAdmin(deps, 'support', 'locked');
    await AdminUser.updateOne(
      { email: 'locked@kiosk.co.ke' },
      { $set: { lockedUntil: new Date(Date.now() + MINUTE), failedAttempts: 5 } },
    );
    const boss = await staff('super_admin');
    await (await staff('finance')).get('/v1/admin/security').expect(403);
    const { body } = await boss.get('/v1/admin/security').expect(200);
    expect(body.staff).toContainEqual(
      expect.objectContaining({
        email: 'locked@kiosk.co.ke',
        wrongTries: 5,
        lockedUntil: expect.any(String),
      }),
    );
    expect(body.denied.length).toBeGreaterThan(0);
    expect(body.code).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|totp|tokenHash/i);
  });
});
