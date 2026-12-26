import { randomUUID } from 'node:crypto';
import { ADMIN_ACCESS, ADMIN_ROLES, hasPower, type AdminPower, type AdminSection } from '@kiosk/shared-types';
import { REPORTS } from '@kiosk/validation';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DocOf } from '../src/database/model';
import { transaction } from '../src/db';
import { createApp } from '../src/app';
import { AdminUser, AuditLog } from '../src/models/admin';
import { Address } from '../src/models/commerce';
import { LedgerEntry, Payout } from '../src/models/finance';
import { Account } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Payment, Refund, Ticket } from '../src/models/payments';
import { seed } from '../src/seed';
import { balance, trialBalance } from '../src/services/ledger';
import { completeOrder } from '../src/services/orders';
import { profitabilityOf } from '../src/services/reports';
import { createAdmin, oneIsEnough, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
let kevin: DocOf<typeof Rider>;
type Admin = Awaited<ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>;
const admin = async (role: (typeof ADMIN_ROLES)[number]): Promise<Admin> => {
  await AdminUser.deleteOne({ email: `${role}@kiosk.co.ke` });
  return (await createAdmin(deps, role)).signIn(app);
};
const send = (a: Admin, method: 'put' | 'patch', path: string, body: object) =>
  request(app)[method](path).set(a.headers).send(body);

beforeEach(async () => {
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
  const res = await amina
    .call('post', '/v1/customer/orders', {
      clientKey: randomUUID(),
      businessId: shop.id,
      items: [{ productId: samosa.id, qty: 4 }],
      fulfilment: 'delivery',
      addressId: (await Address.findOne().orFail()).id,
      paymentMethod: 'cash',
      ...extra,
    })
    .expect(201);
  return Order.findById(res.body.id).orFail();
};
const deliver = async (order: { id: unknown }) => {
  await Order.updateOne(
    { id: order.id },
    { $set: { status: 'on_the_way', deliveryMode: 'kiosk_rider', riderId: kevin.id } },
  );
  return transaction((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
};
const payNow = async (order: { id: string }) => {
  await amina.call('post', '/v1/payments/start', { orderId: order.id }).expect(200);
  await amina.call('post', `/v1/payments/${order.id}/simulate`, { outcome: 'paid' }).expect(200);
};

const none = '0'.repeat(24);
const PAGES: [AdminSection, string][] = [
  ['overview', 'overview'],
  ['orders', 'orders'],
  ['orders', `orders/${none}`],
  ['zones', 'zones'],
  ['businesses', 'businesses'],
  ['businesses', `businesses/${none}`],
  ['approvals', 'applications?role=business'],
  ['riders', 'applications?role=rider'],
  ['riders', 'riders'],
  ['riders', `riders/${none}`],
  ['customers', 'customers'],
  ['customers', `customers/${none}`],
  ['categories', 'categories'],
  ['products', 'products'],
  ['promotions', 'promotions'],
  ['finance', 'finance'],
  ['finance', 'ledger'],
  ['payouts', 'payouts'],
  ['transactions', 'transactions'],
  ['refunds', 'refunds'],
  ['disputes', 'disputes'],
  ['support', 'support'],
  ['audit', 'audit'],
  ['audit', 'activity'],
  ['safety', 'cases'],
  ['safety', `cases/${none}`],
  ['safety', 'links'],
  ['orders', 'flow'],
  ['customers', `contacts?kind=customer&id=${'f'.repeat(24)}`],
  ['support', 'support-times'],
  ['messaging', 'messages'],
  ['messaging', `messages/${none}`],
  ['growth', 'growth'],
  ['health', 'system'],
  ['health', 'health'],
  ['privacy', 'privacy'],
  ['settings', 'permissions'],
  ['businesses', `businesses/${none}/record`],
  ['riders', `riders/${none}/record`],
  ['compliance', 'expiring'],
  ['reports', 'lookup?kind=business'],
  ['settings', 'settings'],
  ['settings', 'staff'],
  ...Object.entries(REPORTS).map(([key, r]): [AdminSection, string] => [r.section, `reports/${key}`]),
];
const zero = `${none}`;
/** Everything that changes money, with the power it needs and the page it sits on. */
const ACTIONS: [AdminPower, AdminSection | null, string, object][] = [
  ['ledger', 'finance', `ledger/${zero}/reverse`, { reason: 'typed twice' }],
  [
    'ledger',
    'finance',
    'expenses',
    {
      key: randomUUID(),
      category: 'sms',
      amount: 5,
      paidOn: '2026-12-01',
      paidFrom: 'bank',
      reference: 'SMS',
    },
  ],
  [
    'ledger',
    'finance',
    'transfers',
    { key: randomUUID(), from: 'mpesa', to: 'bank', amount: 5, reference: 'Sweep' },
  ],
  ['payouts', 'payouts', 'payouts/prepare', { payeeType: 'business' }],
  ['payouts', 'payouts', 'payouts/approve', { ids: [zero] }],
  ['payouts', 'payouts', `payouts/${zero}/cancel`, { reason: 'wrong till' }],
  [
    'payouts',
    'payouts',
    'payouts/hold',
    { payeeType: 'business', payeeId: zero, hold: true, reason: 'dispute' },
  ],
  ['ledger', 'transactions', `transactions/${zero}/match`, { order: 'K-1' }],
  ['refunds', 'transactions', `transactions/${zero}/return`, { reason: 'no order' }],
  [
    'refunds',
    'refunds',
    `refunds/${zero}/decision`,
    { decision: 'approve', borneBy: 'kiosk', reason: 'late' },
  ],
  ['refunds', 'customers', `customers/${zero}/credit`, { key: randomUUID(), amount: 5, reason: 'sorry' }],
  ['cash', null, `riders/${zero}/cash`, { key: randomUUID(), amount: 5 }],
  [
    'tills',
    'businesses',
    `businesses/${zero}/till`,
    { tillKind: 'till', till: '123456', reason: 'new till' },
  ],
  ['prices', 'settings', 'commission', { pct: 1, kind: 'standard', note: 'agreed' }],
  ['staff', 'settings', 'staff', { name: 'New Person', email: 'n@kiosk.co.ke', role: 'support' }],
  ['safety', null, `customers/${zero}/limits`, { limits: ['cash'], reason: 'fraud' }],
  ['messages', 'messaging', `messages/${zero}/cancel`, { reason: 'a typo' }],
  ['jobs', 'health', 'health/run/monitor', {}],
  [
    'privacy',
    'privacy',
    'disclosures',
    {
      accountId: zero,
      askedBy: 'A court',
      authority: 'Order 1',
      receivedOn: '2026-12-01T08:00:00.000Z',
      disclosed: 'A name',
      told: 'yes',
      toldNote: 'By phone',
    },
  ],
];

describe('what each role can open', () => {
  it.each(ADMIN_ROLES)('%s gets 403, and an audit entry, everywhere outside its sections', async (role) => {
    const session = await admin(role);
    for (const [section, path] of PAGES) {
      const allowed =
        ADMIN_ACCESS[role].includes(section) && (!path.startsWith('reports/') || hasPower(role, 'exports'));
      const before = await AuditLog.count({ outcome: 'denied' });
      const { status } = await session.get(`/v1/admin/${path}`);
      expect([path, status]).toEqual([path, allowed ? (path.includes(none) ? 404 : 200) : 403]);
      expect(await AuditLog.count({ outcome: 'denied' })).toBe(before + (allowed ? 0 : 1));
    }
  });

  it.each(ADMIN_ROLES)('%s can only change the money its role is trusted with', async (role) => {
    const session = await admin(role);
    for (const [power, section, path, body] of ACTIONS) {
      const allowed = hasPower(role, power) && (!section || ADMIN_ACCESS[role].includes(section));
      const { status } = await session.post(`/v1/admin/${path}`, body);
      expect([path, status === 403]).toEqual([path, !allowed]);
    }
  });

  it('means nothing without the console’s own service token', async () => {
    const { headers } = await admin('super_admin');
    const { Authorization } = headers;
    await request(app).get('/v1/admin/finance').set({ Authorization }).expect(401);
    await request(app)
      .get('/v1/admin/finance')
      .set({ 'X-Service-Token': headers['X-Service-Token'], Authorization: `Bearer ${amina.token}` })
      .expect(401);
  });
});

describe('finance', () => {
  it('separates GMV, revenue, costs and profit, and agrees with the ledger', async () => {
    const boss = await admin('super_admin');
    await deliver(await place());
    await payNow(await place({ paymentMethod: 'mpesa' }).then(async (o) => o));
    const cost = {
      key: randomUUID(),
      category: 'hosting',
      amount: 40,
      paidFrom: 'bank',
      reference: 'Server',
    };
    const paidOn = new Date().toISOString().slice(0, 10);
    await boss.post('/v1/admin/expenses', { ...cost, paidOn }).expect(200);
    // The same form twice is one expense.
    await boss.post('/v1/admin/expenses', { ...cost, paidOn }).expect(409);
    await transaction(async (s) => {
      await LedgerEntry.create(
        [
          {
            key: 'ride',
            type: 'rider_earning',
            debit: 'rider_cost',
            credit: 'rider_payable',
            amount: 150,
            riderId: kevin.id,
            at: new Date(),
            actor: 'test',
            reference: 'trip',
          },
        ],
        { session: s },
      );
    });
    const { body } = await boss.get('/v1/admin/finance').expect(200);
    expect(body.summary).toMatchObject({
      gmv: 600,
      completedOrders: 1,
      commission: 60,
      deliveryFees: 110,
      riderPayments: 150,
      // The fee doesn't cover the ride: shown as the loss it is, not as revenue.
      deliveryMargin: -40,
      serviceFees: 15,
      grossRevenue: 35,
      netRevenue: 35,
      operatingExpenses: 40,
      operatingProfit: -5,
      expenses: [{ category: 'hosting', amount: 40 }],
    });
    expect(body).toMatchObject({
      balanced: true,
      owedToBusinesses: 540,
      owedToRiders: 150,
      cashWithRiders: 725,
    });
    expect((await trialBalance()).balanced).toBe(true);

    const only = await boss.get('/v1/admin/finance?category=pharmacy').expect(200);
    expect(only.body.summary).toMatchObject({ gmv: 0, commission: 0 });
    const cash = await boss.get('/v1/admin/finance?paymentMethod=cash&estate=Bamburi').expect(200);
    expect(cash.body.summary).toMatchObject({ gmv: 600, commission: 60, serviceFees: 15 });
  });

  it('reverses mistakes, but not entries that belong to something else', async () => {
    const boss = await admin('finance');
    await deliver(await place());
    const find = (type: string) => LedgerEntry.findOne({ type } as object).orFail();
    await oneIsEnough();
    const undo = async (type: string) =>
      boss.post(`/v1/admin/ledger/${(await find(type)).id}/reverse`, { reason: 'Agreed with the shop' });
    expect((await undo('sale')).body.error.code).toBe('USE_ITS_PAGE');
    expect((await undo('customer_payment')).body.error.code).toBe('USE_ITS_PAGE');
    expect((await undo('commission')).status).toBe(200);
    expect((await undo('commission')).status).toBe(409);
    expect(await balance('business_payable', { businessId: shop.id })).toBe(600);
    const range = { from: new Date(0), to: new Date(Date.now() + 1000) };
    expect((await profitabilityOf({}, range)).commission).toBe(0);
    const { body } = await boss.get('/v1/admin/ledger?type=correction').expect(200);
    expect(body.rows).toMatchObject([
      { debit: 'commission_revenue', credit: 'business_payable', amount: 60 },
    ]);
  });

  it('exports CSV and Excel, with formulas in names made harmless', async () => {
    const boss = await admin('super_admin');
    await Business.updateOne({ id: shop.id }, { $set: { name: '=HYPERLINK("http://x")' } });
    await deliver(await place());
    const csv = await boss.get('/v1/admin/reports/commission').expect(200);
    const text = Buffer.from(csv.body.base64, 'base64').toString();
    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(text).toContain(',60,0,60');
    const xlsx = await boss.get('/v1/admin/reports/revenue_daily?format=xlsx').expect(200);
    expect(Buffer.from(xlsx.body.base64, 'base64').subarray(0, 2).toString()).toBe('PK');
    const { default: Excel } = await import('exceljs');
    const book = new Excel.Workbook();
    await book.xlsx.load(Buffer.from(xlsx.body.base64, 'base64') as never);
    const row = book.worksheets[0]!.lastRow!;
    expect([row.getCell(2).value, row.getCell(3).value, row.getCell(4).value]).toEqual([1, 600, 60]);
  });
});

describe('payouts and refunds', () => {
  it('prepares, sends once, and keeps a paused business out', async () => {
    const boss = await admin('finance');
    await deliver(await place());
    const hold = { payeeType: 'business', payeeId: shop.id, reason: 'Open dispute' };
    await boss.post('/v1/admin/payouts/hold', { ...hold, hold: true }).expect(200);
    const prepare = () => boss.post('/v1/admin/payouts/prepare', { payeeType: 'business' });
    expect((await prepare()).body).toEqual({ prepared: 0, amount: 0 });
    await boss.post('/v1/admin/payouts/hold', { ...hold, hold: false }).expect(200);
    expect((await prepare()).body).toEqual({ prepared: 1, amount: 540 });
    const { rows } = (await boss.get('/v1/admin/payouts?view=waiting')).body;
    const ids = [rows[0].id];
    const both = await Promise.all([1, 2].map(() => boss.post('/v1/admin/payouts/approve', { ids })));
    expect(both.map((r) => r.body.results[0].status).sort()).toEqual(['paid', 'refused']);
    expect(await AuditLog.count({ action: 'Approved a payout' })).toBe(1);
    expect(await balance('mpesa')).toBe(-540);
  });

  it('settles a payout Safaricom never answered only from what staff saw on the statement', async () => {
    await oneIsEnough();
    const boss = await admin('finance');
    await deliver(await place());
    await boss.post('/v1/admin/payouts/prepare', { payeeType: 'business' }).expect(200);
    const payout = await Payout.findOne().orFail();
    const resolve = (body: object) => boss.post(`/v1/admin/payouts/${payout.id}/resolve`, body);
    await resolve({ outcome: 'paid', receipt: 'TLK4H7XQ2M' }).expect(409);
    await Payout.updateOne({ id: payout.id }, { $set: { status: 'unknown' } });
    await resolve({ outcome: 'paid', receipt: 'TLK4H7XQ2M' }).expect(200);
    expect(await Payout.findOne()).toMatchObject({ status: 'paid', mpesaRef: 'TLK4H7XQ2M' });
  });

  it('decides a refund once and tells the customer', async () => {
    const boss = await admin('operations');
    const order = await deliver(await place());
    await amina
      .call('post', '/v1/customer/refunds', { orderId: order.id, amount: 200, reason: 'One was missing' })
      .expect(201);
    const { body } = await boss.get('/v1/admin/refunds?view=requested').expect(200);
    const decide = () =>
      boss.post(`/v1/admin/refunds/${body.rows[0].id}/decision`, {
        decision: 'approve',
        borneBy: 'business',
        amount: 150,
        reason: 'The photo shows two missing',
      });
    const both = await Promise.all([decide(), decide()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Refund.findOne()).toMatchObject({ status: 'paid', amount: 150, businessPart: 150 });
    expect(await Payout.count({ payeeType: 'customer' })).toBe(1);
    await settled();
    expect(deps.sent.some((s) => s.message.includes('KSh 150 is on its way back'))).toBe(true);
  });

  it('waits for a second person when the rule asks for one', async () => {
    await oneIsEnough();
    const boss = await admin('super_admin');
    const second = await admin('finance');
    const { configs } = (await boss.get('/v1/admin/settings').expect(200)).body;
    const { value } = configs.find((c: { key: string }) => c.key === 'settlements');
    const put = boss.put('/v1/admin/settings/settlements', {
      value: { ...value, twoPeople: true },
      note: 'Two people for every payout',
    });
    await put.expect(200);
    const order = await deliver(await place());
    await amina
      .call('post', '/v1/customer/refunds', { orderId: order.id, amount: 200, reason: 'One was missing' })
      .expect(201);
    const refund = await Refund.findOne().orFail();
    const decision = { decision: 'approve', borneBy: 'kiosk', reason: 'Our rider was late' };
    await boss.post(`/v1/admin/refunds/${refund.id}/decision`, decision).expect(200);
    const payout = await Payout.findOne({ payeeType: 'customer' }).orFail();
    expect(payout.status).toBe('waiting');
    const own = await boss.post('/v1/admin/payouts/approve', { ids: [payout.id] }).expect(200);
    expect(own.body.results[0].status).toBe('refused');
    const other = await second.post('/v1/admin/payouts/approve', { ids: [payout.id] }).expect(200);
    expect(other.body.results[0].status).toBe('paid');
  });

  it('can’t decline money for an order that never arrived', async () => {
    const boss = await admin('finance');
    const order = await place({ paymentMethod: 'mpesa' });
    await payNow(order);
    await boss.post(`/v1/admin/orders/${order.id}/cancel`, { reason: 'Shop closed early' }).expect(200);
    const refund = await Refund.findOne().orFail();
    const res = await boss.post(`/v1/admin/refunds/${refund.id}/decision`, {
      decision: 'decline',
      note: 'nope',
    });
    expect(res.body.error.code).toBe('CANT_DECLINE');
  });
});

describe('unmatched M-Pesa money', () => {
  const arrive = async (amount: number, phone = '254711903266') => {
    const payment = await Payment.create({
      amount,
      phone,
      checkoutRequestId: `ws_${randomUUID()}`,
      mpesaReceipt: `TLK${Math.random().toString(36).slice(2, 9).toUpperCase().padEnd(7, 'A')}`,
      status: 'confirmed',
      verifiedAt: new Date(),
    });
    await LedgerEntry.create({
      key: `payment:${payment.id}`,
      type: 'customer_payment',
      debit: 'mpesa',
      credit: 'unmatched_receipts',
      amount,
      at: new Date(),
      actor: 'test',
      reference: payment.mpesaReceipt!,
    });
    return payment;
  };

  it('goes to an order only when the amount is exactly right, once', async () => {
    const boss = await admin('finance');
    const order = await place({ paymentMethod: 'mpesa' });
    const match = (p: { id: string }) =>
      boss.post(`/v1/admin/transactions/${p.id}/match`, { order: order.number });
    expect((await match(await arrive(700))).body.error.code).toBe('NO_MATCH');
    const right = await arrive(725);
    const both = await Promise.all([match(right), match(right)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await Order.findById(order.id).orFail()).paymentStatus).toBe('paid');
    expect(await balance('customer_deposits')).toBe(725);
    expect((await match(await arrive(725))).body.error.code).toBe('ORDER_CLOSED');
  });

  it('can go back to its sender, once, when the number is known', async () => {
    const boss = await admin('finance');
    const giveBack = (p: { id: string }) =>
      boss.post(`/v1/admin/transactions/${p.id}/return`, { reason: 'No order for this' });
    const p = await arrive(300);
    const both = await Promise.all([giveBack(p), giveBack(p)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await balance('unmatched_receipts')).toBe(0);
    expect(await balance('refunds_payable')).toBe(0);
    expect((await giveBack(await arrive(300, '2547XXXXX266'))).body.error.code).toBe('NO_PHONE');
  });
});

describe('running the marketplace', () => {
  it('finds people by name, and riders whose documents run out within 30 days', async () => {
    const a = await admin('super_admin');
    for (const list of ['customers', 'riders', 'transactions', 'orders'])
      for (const q of ['Kevin', '0798']) await a.get(`/v1/admin/${list}?q=${q}`).expect(200);
    const named = (await a.get('/v1/admin/riders?q=Kevin').expect(200)).body.rows;
    expect(named.map((r: { id: string }) => r.id)).toEqual([kevin.id]);

    const due = async (days: number) => {
      const expiresAt = new Date(Date.now() + days * 86_400_000);
      await Rider.updateOne(
        { id: kevin.id },
        { $set: { documents: [{ type: 'licence', fileKey: 'x', verified: true, expiresAt }] } },
      );
      const { rows } = (await a.get('/v1/admin/riders?view=documents').expect(200)).body;
      return rows.some((r: { id: string }) => r.id === kevin.id);
    };
    expect(await due(10)).toBe(true);
    expect(await due(90)).toBe(false);
  });

  it('suspends a business, which then can’t take orders', async () => {
    const ops = await admin('operations');
    const path = `/v1/admin/businesses/${shop.id}/status`;
    await ops.post(path, { status: 'suspended', reason: 'Permit ran out' }).expect(200);
    await ops.post(path, { status: 'suspended', reason: 'Permit ran out' }).expect(409);
    const res = await amina.call('get', `/v1/catalog/businesses/${shop.id}`);
    expect(res.status).toBe(404);
    await settled();
    expect(deps.sent.at(-1)!.message).toContain('Permit ran out');
  });

  it('changes a till only for trusted roles, and warns the owner', async () => {
    const officer = await admin('verification');
    await officer
      .post(`/v1/admin/businesses/${shop.id}/till`, {
        tillKind: 'paybill',
        till: '400200',
        reason: 'Checked letter',
      })
      .expect(200);
    await settled();
    expect(deps.sent.at(-1)).toMatchObject({
      phone: '254722000002',
      message: expect.stringContaining('400200'),
    });
  });

  it('hides a reported listing from the shop as well', async () => {
    const ops = await admin('operations');
    const beer = await Product.findOne({ name: /Tusker/ }).orFail();
    const report = () =>
      amina.call('post', `/v1/catalog/products/${beer.id}/report`, { reason: 'not_allowed' });
    await report().expect(200);
    await report().expect(200);
    const { body } = await ops.get('/v1/admin/products?view=flagged').expect(200);
    expect(body.rows).toMatchObject([
      { name: 'Tusker Lager 500ml', reports: 1, reason: 'Shouldn’t be sold' },
    ]);
    await ops
      .post(`/v1/admin/products/${beer.id}`, { action: 'hide', reason: 'We don’t sell beer here' })
      .expect(200);
    expect(await Product.findById(beer.id)).toMatchObject({ blocked: true, available: false, reports: 0 });
  });

  it('counts in a rider’s cash once', async () => {
    const ops = await admin('rider_ops');
    await deliver(await place());
    const body = { key: randomUUID(), amount: 700 };
    const both = await Promise.all([1, 2].map(() => ops.post(`/v1/admin/riders/${kevin.id}/cash`, body)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await Rider.findById(kevin.id).orFail()).cashInHand).toBe(25);
    await ops.post(`/v1/admin/riders/${kevin.id}/cash`, { key: randomUUID(), amount: 26 }).expect(409);
  });

  it('keeps what a customer wrote from staff who only look after riders', async () => {
    const order = await place();
    const { id: accountId } = await Account.findOne({ phone: '254712345678' }).orFail();
    const about = { accountId, orderId: order.id, kind: 'support' as const };
    await Ticket.create({ ...about, role: 'customer', message: 'Something private' });
    await Ticket.create({ ...about, role: 'rider', message: 'The gate was locked' });
    const [riders, support] = [await admin('rider_ops'), await admin('support')];
    const read = async (who: Admin, path: string) =>
      JSON.stringify((await who.get(`/v1/admin/${path}`).expect(200)).body);
    const page = `orders/${order.id}`;
    expect(await read(support, page)).toContain('Something private');
    expect(await read(riders, page)).not.toContain('Something private');
    expect(await read(riders, page)).toContain('The gate was locked');
    const tickets = async (who: Admin) => (await read(who, 'feed')).match(/"kind":"ticket"/g)?.length ?? 0;
    expect([await tickets(support), await tickets(riders)]).toEqual([2, 1]);
  });

  it('gives goodwill credit once, as KIOSK’s cost', async () => {
    const ops = await admin('operations');
    const { id } = await Account.findOne({ phone: '254712345678' }).orFail();
    const body = { key: randomUUID(), amount: 100, reason: 'Late order' };
    await ops.post(`/v1/admin/customers/${id}/credit`, body).expect(200);
    await ops.post(`/v1/admin/customers/${id}/credit`, body).expect(409);
    expect((await Account.findById(id).orFail()).credit).toBe(100);
    expect(await balance('refund_loss')).toBe(100);
  });

  it('shows documents only to the staff who check them, and records each look', async () => {
    await Business.updateOne(
      { id: shop.id },
      {
        $set: {
          documents: [
            { type: 'national_id', fileKey: `document/${none}/${randomUUID()}.jpg`, verified: false },
          ],
        },
      },
    );
    const path = `/v1/admin/documents/business/${shop.id}/link`;
    for (const role of ['operations', 'finance', 'support', 'rider_ops'] as const)
      await (await admin(role)).post(path, { type: 'national_id' }).expect(403);
    const { body } = await (await admin('verification')).post(path, { type: 'national_id' }).expect(200);
    expect(body.url).toContain('signature=');
    expect(await AuditLog.count({ action: 'Viewed a national id' })).toBe(1);
  });

  it('answers a ticket and passes it on as a dispute', async () => {
    const support = await admin('support');
    await amina.call('post', '/v1/me/support', { message: 'My order arrived cold' }).expect(201);
    const ticket = await Ticket.findOne().orFail();
    await support
      .post(`/v1/admin/support/${ticket.id}`, { action: 'reply', text: 'So sorry, looking now' })
      .expect(200);
    await support.post(`/v1/admin/support/${ticket.id}`, { action: 'dispute' }).expect(200);
    const { body } = await support.get('/v1/admin/disputes?view=open').expect(200);
    expect(body.rows).toMatchObject([{ message: 'My order arrived cold', reply: 'So sorry, looking now' }]);
    await support
      .post(`/v1/admin/disputes/${ticket.id}`, { action: 'resolve', text: 'Refunded in part' })
      .expect(409);
    await support
      .post(`/v1/admin/disputes/${ticket.id}/decide`, {
        decision: 'partly',
        atFault: 'rider',
        text: 'It took too long to reach you, so part of it goes back.',
      })
      .expect(200);
    await support.post(`/v1/admin/disputes/${ticket.id}`, { action: 'take' }).expect(409);
  });

  it('starts a code with a hard budget', async () => {
    const ops = await admin('operations');
    const code = {
      code: 'gas100',
      name: 'KSh 100 off gas',
      type: 'fixed',
      value: 100,
      budget: 150,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    await ops.post('/v1/admin/promotions', code).expect(201);
    await ops.post('/v1/admin/promotions', code).expect(409);
    await ops.post('/v1/admin/promotions', { ...code, code: 'BIG', type: 'percent', value: 95 }).expect(400);
    expect((await place({ code: 'GAS100' })).discount).toBe(100);
    const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
    const second = await amina.call('post', '/v1/customer/orders/quote', {
      businessId: shop.id,
      items: [{ productId: samosa.id, qty: 4 }],
      fulfilment: 'pickup',
      code: 'GAS100',
    });
    expect(second.body.error?.code ?? second.body.discount).not.toBe(100);
  });
});

describe('settings', () => {
  beforeEach(oneIsEnough);
  it('changes a rate for new orders only, from the date given', async () => {
    const boss = await admin('super_admin');
    const before = await place();
    await boss
      .post('/v1/admin/commission', { category: 'restaurants', pct: 7.5, kind: 'standard', note: 'December' })
      .expect(201);
    const value = { bands: [{ upTo: null, fee: 30 }] };
    const saved = await send(boss, 'put', '/v1/admin/settings/serviceFee', {
      value,
      note: 'One fee for all',
    }).expect(200);
    expect(saved.body.commission.byCategory).toContainEqual({ category: 'restaurants', pct: 7.5 });
    const after = await place();
    expect(after).toMatchObject({ commissionPct: 7.5, serviceFee: 30 });
    expect(await Order.findById(before.id)).toMatchObject({ commissionPct: 10, serviceFee: 15 });
    await send(boss, 'put', '/v1/admin/settings/delivery', { value: { bands: [] }, note: 'empty' }).expect(
      400,
    );
    await send(boss, 'put', '/v1/admin/settings/delivery', {
      value: {},
      note: 'last year',
      acceptLoss: true,
      effectiveFrom: '2020-01-01T00:00:00.000Z',
    }).expect(400);
    expect(await AuditLog.count({ action: /Changed Customer service fee/ })).toBe(1);
  });

  it('adds staff with one-time details, and ends sessions when a role changes', async () => {
    const boss = await admin('super_admin');
    const login = await boss
      .post('/v1/admin/staff', {
        name: 'Joyce Kerubo',
        email: 'Joyce@kiosk.co.ke',
        role: 'finance',
      })
      .expect(201);
    expect(login.body).toMatchObject({
      email: 'joyce@kiosk.co.ke',
    });
    const joyce = await AdminUser.findOne({ email: 'joyce@kiosk.co.ke' }).orFail();
    const support = await admin('support');
    const { id } = await AdminUser.findOne({ role: 'support' }).orFail();
    await boss.post(`/v1/admin/staff/${id}/role`, { role: 'finance', reason: 'Moved' }).expect(200);
    await support.get('/v1/admin/me').expect(401);
    expect(await AdminUser.findById(id)).toMatchObject({ role: 'finance' });
    const me = await AdminUser.findOne({ role: 'super_admin' }).orFail();
    await boss.post(`/v1/admin/staff/${me.id}/role`, { role: 'support', reason: 'test' }).expect(409);
    expect(joyce).toMatchObject({ madeBy: me.id, invitedBy: me.id, status: 'active' });
  });

  it('lets someone change their own password', async () => {
    const support = await admin('support');
    const change = (current: string) =>
      support.post('/v1/admin/me/password', { current, next: 'a much better password' });
    await change('wrong').expect(400);
    await change('correct horse battery').expect(200);
    await support.get('/v1/admin/me').expect(200);
  });
});
