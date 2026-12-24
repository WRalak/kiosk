import { DatabaseError } from '../src/database/client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { Counter } from '../src/models/commerce';
import { Job } from '../src/models/delivery';
import { LedgerEntry } from '../src/models/finance';
import { Account, OtpCode } from '../src/models/identity';
import { Business, Order, Rider } from '../src/models/marketplace';
import { AppDay, Fault, Incident } from '../src/models/ops';
import { Payment } from '../src/models/payments';
import { clean } from '../src/services/faults';
import { beat, findProblems, runMonitor } from '../src/services/monitor';
import { reconcile } from '../src/services/reconcile';
import { createAdmin, createOrder, testDeps, type TestDeps } from './helpers';

const HOOK = 'https://hooks.example.test/abc';
let deps: TestDeps;
let told: string[];
const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const keys = async () => (await findProblems()).map((p) => p.key).sort();

beforeEach(() => {
  told = [];
  deps = testDeps({ ALERT_WEBHOOK_URL: HOOK, ALERT_PHONES: '0700000099' });
  deps.http = vi.fn(async (_url, init) => {
    told.push((JSON.parse(String(init!.body)) as { text: string }).text);
    return new Response('ok');
  }) as unknown as typeof fetch;
});
afterEach(() => vi.useRealTimers());

const smsDown = async () => {
  for (let i = 0; i < 3; i++) await deps.report('sms', new Error('No credit'), { message: 'SMS failed' });
};

const shopAndCustomer = async () => {
  const { id: customerId } = await Account.create({ phone: '254712345670' });
  const { id } = await Business.create({
    name: 'Shop',
    category: 'kiosks',
    estate: 'Nyali',
    landmark: 'x',
    opensAt: '08:00',
    closesAt: '20:00',
    till: '5123456',
    kraPin: 'A123456789B',
    deliveryModes: ['kiosk_rider'],
  });
  return { id, customerId };
};

describe('failures', () => {
  it('are kept without phone numbers, codes, emails or tokens', async () => {
    await deps.report(
      'sms',
      new Error(`Refused 254712345678, code 246810, to a@b.co, token ${'x'.repeat(43)}`),
    );
    const { message, detail } = (await Fault.findOne().orFail()) as { message: string; detail?: string };
    expect(`${message}${detail}`).not.toMatch(/2547|246810|a@b\.co|xxxx/);
    expect(clean('Payment 65f000000000000000000001 failed', 99)).toBe('Payment # failed');
  });

  it('count an error nobody expected, with the reference shown to the person', async () => {
    const app = createApp(deps);
    vi.spyOn(Order, 'find').mockImplementationOnce(() => {
      throw new Error('Broken');
    });
    vi.spyOn(Counter, 'find').mockImplementationOnce(() => {
      throw new Error('Broken');
    });
    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    const res = await boss.get('/v1/admin/health').expect(500);
    expect(res.body.error.message).toBe('Something went wrong. Try again.');
    await vi.waitFor(async () =>
      expect(await Fault.findOne({ kind: 'server' })).toMatchObject({ requestId: res.body.error.requestId }),
    );
    vi.restoreAllMocks();
  });

  it('says to try again, at once, when the database is away', async () => {
    const app = createApp(deps);
    const away = new DatabaseError(
      Object.assign(new Error('connect ECONNREFUSED 10.0.0.5'), { code: 'ECONNREFUSED' }) as never,
    );
    vi.spyOn(OtpCode, 'findOne').mockRejectedValueOnce(away);
    const res = await request(app).post('/v1/auth/otp').send({ phone: '0712345678' }).expect(503);
    expect(res.headers['retry-after']).toBe('30');
    expect(JSON.stringify(res.body)).not.toContain('10.0.0.5');
    vi.restoreAllMocks();
  });

  it('take crash reports from phones, a few at a time, and only the console may speak for itself', async () => {
    const app = createApp(deps);
    const send = (body: object, headers = {}) => request(app).post('/v1/crashes').set(headers).send(body);
    await send({ source: 'app', message: 'x is undefined', platform: 'android 14' }).expect(200);
    await send({ source: 'console', message: 'Page broke' }).expect(200);
    await send(
      { source: 'console', message: 'Page broke' },
      { 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN },
    );
    expect((await Fault.find().sort({ id: 1 })).map((f) => f.kind)).toEqual(['app', 'app', 'console']);
    for (let i = 0; i < 7; i++) await send({ source: 'app', message: 'again' }).expect(200);
    await send({ source: 'app', message: 'again' }).expect(429);
  });
});

describe('the monitor', () => {
  it('is quiet when nothing is wrong', async () => {
    await runMonitor(deps);
    expect(told).toEqual([]);
    expect(await Incident.count()).toBe(0);
  });

  it('tells people once, reminds them, and says when it is over', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00Z') });
    await smsDown();
    await Promise.all([runMonitor(deps), runMonitor(deps)]);
    expect(told).toEqual([expect.stringContaining('KIOSK development: SMS messages are failing')]);
    expect(deps.sent).toEqual([{ phone: '254700000099', message: told[0] }]);
    vi.setSystemTime(minutes(1));
    await runMonitor(deps);
    expect(told).toHaveLength(1);
    vi.setSystemTime(minutes(30));
    await runMonitor(deps);
    expect(told[1]).toContain('Over: SMS messages are failing');
    expect(await Incident.find()).toMatchObject([{ open: false }]);
    // Only the bad news is worth waking someone for.
    expect(deps.sent).toHaveLength(1);
  });

  it('keeps going when a channel is down', async () => {
    deps.http = vi.fn(async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
    await smsDown();
    await runMonitor(deps);
    expect(deps.sent).toHaveLength(1);
    expect(await Incident.count({ open: true })).toBe(1);
  });

  it('notices work that has stopped', async () => {
    await beat('payments');
    expect(await keys()).toEqual([]);
    await beat('payments', Date.now() - 10 * 60_000);
    expect(await keys()).toEqual(['beat:payments']);
  });

  it('notices failing payments, but not customers who cancel', async () => {
    const pay = (i: number, resultCode: string) =>
      Payment.create({
        amount: 10,
        checkoutRequestId: `ws_${resultCode}_${i}`,
        status: 'failed',
        resultCode,
      });
    for (let i = 0; i < 6; i++) await pay(i, '1032');
    expect(await keys()).toEqual([]);
    for (let i = 0; i < 6; i++) await pay(i, '26');
    expect(await keys()).toEqual(['payments-failing']);
  });

  it('notices orders nobody answers and deliveries nobody takes', async () => {
    const { id, customerId } = await shopAndCustomer();
    const order = await createOrder(id, customerId);
    const job = await Job.create({
      businessId: id,
      pickup: { type: 'Point', coordinates: [39.7, -4] },
      estate: 'Nyali',
      drops: [],
      distanceKm: 1,
      earnings: 75,
    });
    expect(await keys()).toEqual([]);
    const old = { $set: { updatedAt: minutes(-20), createdAt: minutes(-20) } };
    await Order.updateOne({ id: order.id }, old);
    await Job.updateOne({ id: job.id }, old);
    expect(await keys()).toEqual(['no-rider', 'not-accepted']);
  });

  it('notices a rider who accepted a job and never collected it', async () => {
    const { id, customerId } = await shopAndCustomer();
    const rider = await Rider.create({ accountId: customerId, vehicle: 'motorbike', estate: 'Nyali' });
    const trip = {
      businessId: id,
      riderId: rider.id,
      pickup: { type: 'Point' as const, coordinates: [39.7, -4] },
      estate: 'Nyali',
      drops: [],
      distanceKm: 1,
      earnings: 75,
      status: 'accepted' as const,
    };
    const job = await Job.create({ ...trip, acceptedAt: minutes(-40) });
    expect(await keys()).toEqual([]);
    await Job.updateOne({ id: job.id }, { $set: { acceptedAt: minutes(-46) } });
    expect(await keys()).toEqual(['not-collected']);
  });

  it('shows on the console to those who may see it', async () => {
    const app = createApp(deps);
    await smsDown();
    await runMonitor(deps);
    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    const { body } = await boss.get('/v1/admin/health').expect(200);
    expect(body).toMatchObject({
      incidents: [{ title: 'SMS messages are failing', level: 'critical', closedAt: null }],
      faults: [{ kind: 'sms', count: 3 }],
      alerts: { webhook: true, phones: 1, heartbeat: false },
    });
    const overview = await boss.get('/v1/admin/overview').expect(200);
    expect(overview.body.alerts).toContainEqual(
      expect.objectContaining({ section: 'health', level: 'critical' }),
    );
    const support = await (await createAdmin(deps, 'support')).signIn(app);
    await support.get('/v1/admin/health').expect(403);
  });
});

describe('the ledger check', () => {
  it('finds money that was never booked', async () => {
    const { id, customerId } = await shopAndCustomer();
    expect(await reconcile()).toEqual([]);
    const order = await createOrder(id, customerId, { status: 'delivered', deliveredAt: new Date() });
    await Payment.create({
      amount: 160,
      checkoutRequestId: 'ws_1',
      mpesaReceipt: 'TLK4H7XQ2M',
      status: 'confirmed',
      verifiedAt: new Date(),
    });
    expect((await reconcile()).map((m) => `${m.title}: ${m.detail}`)).toEqual([
      '1 confirmed payments missing from the ledger: TLK4H7XQ2M',
      `1 delivered orders missing from the ledger: ${order.number}`,
    ]);
    await runMonitor(deps);
    expect(told.join()).toContain('Stop approving payouts');
  });

  it('finds an order marked paid by anything but a confirmed payment, and money left in the middle', async () => {
    const { id, customerId } = await shopAndCustomer();
    const order = await createOrder(id, customerId, { paymentMethod: 'mpesa', paymentStatus: 'paid' });
    await LedgerEntry.create({
      key: 'x',
      type: 'sale',
      debit: 'order_clearing',
      credit: 'business_payable',
      amount: 50,
      reference: 'x',
      actor: 'test',
      orderId: order.id,
      at: new Date(),
    });
    expect((await reconcile()).map((m) => m.title)).toEqual([
      '1 orders marked paid with no confirmed payment',
      '1 orders whose money wasn’t fully shared out',
    ]);
  });
});

describe('how the app does on people’s phones', () => {
  const start = {
    app: 'rider',
    platform: 'android',
    version: '1.0.0',
    startMs: 2100,
    broke: false,
    requests: 40,
    failures: 1,
  };
  it('is added up by version, says nothing about anyone, and a shaky version opens a problem', async () => {
    const app = createApp(deps);
    const send = (body: object) => request(app).post('/v1/app-starts').send(body);
    await send(start).expect(200);
    await send({ ...start, startMs: 6000, broke: true, failures: 3 }).expect(200);
    await send({ ...start, startMs: null, requests: 0, failures: 0 }).expect(200);
    await send({ ...start, app: 'admin' }).expect(400);
    await send({ ...start, phone: '0712345678' }).expect(400);
    await send({ ...start, version: 'x'.repeat(41) }).expect(400);
    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    expect((await boss.get('/v1/admin/health').expect(200)).body.apps).toEqual([
      {
        app: 'rider',
        platform: 'android',
        version: '1.0.0',
        starts: 3,
        withoutCrash: 66.7,
        startedIn3s: 50,
        failedRequests: 5,
      },
    ]);
    const [day, ...more] = await AppDay.find();
    expect(more).toHaveLength(0);
    expect(Object.keys(day!).sort()).toEqual([
      'app',
      'broke',
      'day',
      'failures',
      'id',
      'platform',
      'requests',
      'starts',
      'timed',
      'version',
      'within3s',
    ]);
    expect(await keys()).not.toContain('app-crashes');
    await AppDay.updateOne({}, { $set: { starts: 1000, broke: 20 } });
    expect(await keys()).toContain('app-crashes');
  });
});
