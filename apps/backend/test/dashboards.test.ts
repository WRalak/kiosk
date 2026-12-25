import { randomUUID } from 'node:crypto';
import {
  ADMIN_ACCESS,
  ADMIN_POWERS,
  ADMIN_ROLES,
  DASHBOARD,
  DASHBOARD_OF,
  WIDGET_KEYS,
  WIDGETS,
  widgetsOf,
  type AdminRole,
  type WidgetKey,
} from '@kiosk/shared-types';
import type { AdminDashboard } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { rows, type DocOf } from '../src/database/model';
import { AdminSession, AdminUser, Approval, AuditLog, RoleAccess } from '../src/models/admin';
import { Address, Promotion } from '../src/models/commerce';
import { Job } from '../src/models/delivery';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Refund, Ticket } from '../src/models/payments';
import { seed } from '../src/seed';
import { createAdmin, oneIsEnough, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

type Staff = Awaited<ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>;
const reason = 'Agreed with the owner';
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
let kevin: DocOf<typeof Rider>;
const staff = async (role: string, who?: string) => (await createAdmin(deps, role, who)).signIn(app);
const board = async (by: Staff, days?: number) =>
  (await by.get(`/v1/admin/dashboard${days ? `?days=${days}` : ''}`).expect(200)).body as AdminDashboard;
const keys = (d: AdminDashboard) => d.groups.flatMap((g) => g.widgets.map((w) => w.key));
const value = (d: AdminDashboard, key: WidgetKey) =>
  d.groups.flatMap((g) => g.widgets).find((w) => w.key === key)?.value;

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
/** A job on offer for an order that is ready to go. */
const offer = async (extra: object = {}) => {
  const order = await place();
  await Order.updateOne({ id: order.id }, { $set: { status: 'ready', deliveryMode: 'kiosk_rider' } });
  const job = await Job.create({
    businessId: shop.id,
    pickup: { type: 'Point', coordinates: [39.7, -4] },
    estate: 'Nyali',
    drops: [
      {
        orderId: order.id,
        estate: 'Nyali',
        location: { type: 'Point', coordinates: [39.71, -4.01] },
        collectCash: 0,
        items: 1,
        status: 'waiting',
      },
    ],
    distanceKm: 2,
    earnings: 75,
    ...extra,
  });
  return { order, job };
};
const online = () =>
  Rider.updateOne({ id: kevin.id }, { $set: { status: 'online', suspended: false, cashInHand: 0 } });

describe.each(ADMIN_ROLES.map((role) => [role] as const))('the dashboard of %s', (role) => {
  it('is its own, with only what the role may see', async () => {
    const by = await staff(role);
    const me = (await by.get('/v1/admin/me').expect(200)).body;
    const d = await board(by);
    const name = DASHBOARD_OF[role];
    expect([d.dashboard, me.dashboard]).toEqual([name, name]);
    expect(d.title).toBe(DASHBOARD[name].title);
    const sections = ADMIN_ACCESS[role];
    for (const g of d.groups)
      for (const w of g.widgets) {
        const spec = WIDGETS[w.key];
        const totals = 'totals' in spec && spec.totals && sections.includes('growth');
        expect(sections.includes(spec.section) || totals, `${role} sees ${w.key}`).toBe(true);
        if (w.path) expect(sections, w.key).toContain(spec.section);
      }
    // Everything that was left out needs a part this role doesn't have.
    for (const key of widgetsOf(name).filter((k) => !keys(d).includes(k)))
      expect(sections, key).not.toContain(WIDGETS[key].section);
    for (const c of d.charts) expect(c.points.every((p) => p.values.length === c.names.length)).toBe(true);
  });
  it('can’t be swapped for another by asking', async () => {
    const by = await staff(role);
    await by.get('/v1/admin/dashboard?dashboard=platform').expect(400);
    const other = WIDGET_KEYS.find((k) => !widgetsOf(DASHBOARD_OF[role]).includes(k))!;
    await by.put('/v1/admin/dashboard', { order: [other], hidden: [] }).expect(403);
  });
  it('comes with an API that refuses everything else', async () => {
    const by = await staff(role);
    const sections = ADMIN_ACCESS[role] as readonly string[];
    const may = (power: keyof typeof ADMIN_POWERS) =>
      (ADMIN_POWERS[power] as readonly AdminRole[]).includes(role);
    const checks: [string, boolean][] = [
      ['/orders', sections.includes('orders')],
      ['/dispatch', sections.includes('riders') && may('dispatch')],
      ['/boards/finance', sections.includes('finance')],
      ['/finance/cash', sections.includes('finance')],
      ['/ledger', sections.includes('finance')],
      ['/communications', sections.includes('support')],
      ['/segments', sections.includes('messaging')],
      ['/business-issues', sections.includes('businesses')],
      ['/customers', sections.includes('customers')],
      ['/boards/customers', sections.includes('customers') || sections.includes('growth')],
      ['/permissions', sections.includes('roles')],
      ['/reports/orders', sections.includes('orders') && may('exports')],
    ];
    const answers = await Promise.all(checks.map(([path]) => by.get(`/v1/admin${path}`)));
    expect(answers.map((r, i) => [checks[i]![0], r.status])).toEqual(
      checks.map(([path, ok]) => [path, ok ? 200 : 403]),
    );
  });
});

describe('what the figures say', () => {
  it('are counted from the records, and move with them', async () => {
    const boss = await staff('super_admin');
    const before = await board(boss);
    await place();
    const after = await board(boss);
    for (const key of ['orders_today', 'orders_all', 'orders_pending', 'orders_active'] as const)
      expect(value(after, key), key).toBe((value(before, key) as number) + 1);
    await Order.updateMany({}, { $set: { status: 'preparing' } });
    const kitchen = await board(await staff('operations'));
    expect(value(kitchen, 'orders_preparing')).toBe(await Order.count({ review: false }));
  });
  it('open lists of the same length', async () => {
    const ops = await staff('operations');
    const late = await place();
    await offer();
    await rows(
      sql`update orders set created_at = now() - interval '2 hours', status = 'accepted' where id = ${late.id}`,
    );
    const d = await board(ops);
    for (const [key, view] of [
      ['deliveries_late', 'late'],
      ['orders_unassigned', 'unassigned'],
      ['orders_preparing', 'kitchen'],
      ['orders_pending', 'pending'],
      ['orders_active', 'progress'],
    ] as const) {
      const list = (await ops.get(`/v1/admin/orders?view=${view}`).expect(200)).body;
      expect(list.total, key).toBe(value(d, key));
    }
    expect(value(d, 'deliveries_late')).toBeGreaterThan(0);
    expect(value(d, 'orders_unassigned')).toBeGreaterThan(0);
  });
  it('say so when there is nothing to compare with', async () => {
    await rows(sql`update orders set created_at = now() - interval '3 days'`);
    const d = await board(await staff('analyst'), 7);
    expect(value(d, 'orders_growth')).toBeNull();
  });
  it('compare with the period before', async () => {
    const [a, b, c] = [await place(), await place(), await place()];
    await rows(sql`update orders set created_at = now() - interval '400 days'`);
    await rows(sql`update orders set created_at = now() where id in (${a.id}, ${b.id})`);
    await rows(sql`update orders set created_at = now() - interval '10 days' where id = ${c.id}`);
    expect(value(await board(await staff('analyst'), 7), 'orders_growth')).toBe(100);
  });
  it('leave names out for whoever studies totals', async () => {
    const analyst = await staff('analyst');
    const riders = (await analyst.get('/v1/admin/boards/riders').expect(200)).body;
    expect([riders.riders, riders.late]).toEqual([[], []]);
    const d = await board(analyst);
    expect(JSON.stringify(d)).not.toMatch(/Amina|Kevin|\+254/);
  });
});

describe('arranging it', () => {
  it('sorts and hides one’s own, and nobody else’s', async () => {
    const support = await staff('support');
    const mine = widgetsOf('support');
    const order = [...mine].reverse();
    await support.put('/v1/admin/dashboard', { order, hidden: ['tickets_open'] }).expect(200);
    const d = await board(support);
    expect(keys(d)).not.toContain('tickets_open');
    expect(d.hidden.map((h) => h.key)).toEqual(['tickets_open']);
    expect(keys(d)[0]).toBe('tickets_minutes');
    expect(keys(await board(await staff('support', 'second')))).toEqual(
      mine.filter((k) => ADMIN_ACCESS.support.includes(WIDGETS[k].section)),
    );
    expect(await AuditLog.exists({ action: 'Arranged their dashboard' })).toBeTruthy();
  });
  it('works for someone who may change nothing else', async () => {
    const viewer = await staff('read_only');
    await viewer.put('/v1/admin/dashboard', { order: ['riders_active'], hidden: [] }).expect(200);
    expect(keys(await board(viewer))[0]).toBe('riders_active');
  });
});

describe('a role someone made', () => {
  const make = async (extra: object = {}) => {
    const boss = await staff('super_admin');
    const res = await boss
      .post('/v1/admin/roles', {
        name: 'Night dispatcher',
        dashboard: 'operations',
        sections: ['overview', 'orders', 'riders'],
        manage: ['orders'],
        powers: ['dispatch'],
        reason,
        ...extra,
      })
      .expect(201);
    return { boss, role: res.body.role as string };
  };
  it('opens the dashboard chosen for it, with only what it may see', async () => {
    const { role } = await make();
    const d = await board(await staff(role, 'night'));
    expect(d.dashboard).toBe('operations');
    expect(keys(d)).toContain('orders_active');
    expect(d.charts.map((c) => c.key)).toEqual(['deliveries']);
    expect(d.blocks).toContain('unassigned');
    expect(d.blocks).not.toContain('live');
  });
  it('choosing a dashboard gives no permission', async () => {
    const { role } = await make({ dashboard: 'platform', sections: ['overview'], manage: [], powers: [] });
    const by = await staff(role, 'curious');
    const d = await board(by);
    expect(d.dashboard).toBe('platform');
    expect(keys(d)).toEqual([]);
    await by.get('/v1/admin/boards/finance').expect(403);
  });
  it('can be kept from adding, editing or deleting, each by itself', async () => {
    const { role } = await make({
      sections: ['overview', 'promotions', 'safety'],
      manage: ['promotions', 'safety'],
      powers: ['safety'],
      without: ['create'],
    });
    const by = await staff(role, 'editor');
    const customer = await rows<{ id: string }>(sql`select id from accounts limit 1`);
    const open = () =>
      by.post('/v1/admin/cases', {
        title: 'Something odd',
        kind: 'other',
        subject: { kind: 'customer', id: customer[0]!.id },
        note: 'Look at this',
      });
    expect((await open()).status).toBe(403);
    expect(await AuditLog.exists({ outcome: 'denied', actor: /editor/ })).toBeTruthy();
    const code = await Promotion.findOne({ active: true, businessId: { $exists: false } }).orFail();
    await by.post(`/v1/admin/promotions/${code.id}/active`, { active: false }).expect(200);
  });
  it('changes at once, on the next request', async () => {
    const { boss, role } = await make();
    await oneIsEnough();
    const by = await staff(role, 'night');
    await by.get('/v1/admin/orders').expect(200);
    await boss
      .put(`/v1/admin/permissions/${role}`, { sections: ['overview'], manage: [], powers: [], reason })
      .expect(200);
    await by.get('/v1/admin/orders').expect(403);
    expect(keys(await board(by))).toEqual([]);
  });
  it('can’t be made by anyone but a super admin', async () => {
    for (const role of ADMIN_ROLES.filter((r) => r !== 'super_admin')) {
      const res = await (
        await staff(role)
      ).post('/v1/admin/roles', { name: 'Mine', sections: ['overview'], manage: [], powers: [], reason });
      expect(res.status, role).toBe(403);
    }
  });
});

describe('downloading reports', () => {
  it('is a permission of its own, checked by the server', async () => {
    const finance = await staff('finance');
    await finance.get('/v1/admin/reports/ledger').expect(200);
    await RoleAccess.create({
      role: 'finance',
      sections: [...ADMIN_ACCESS.finance],
      manage: ['finance'],
      powers: ['ledger'],
      by: 'test',
      reason,
    });
    await finance.get('/v1/admin/reports/ledger').expect(403);
    await (await staff('support')).get('/v1/admin/reports/never_ordered').expect(403);
  });
});

describe('someone suspended', () => {
  it('is shut out of their dashboard at once', async () => {
    const boss = await staff('super_admin');
    const ops = await staff('operations');
    await board(ops);
    const { id } = await AdminUser.findOne({ role: 'operations' }).orFail();
    await boss.post(`/v1/admin/staff/${id}/status`, { status: 'suspended', reason }).expect(200);
    await ops.get('/v1/admin/dashboard').expect(401);
    await ops.get('/v1/admin/orders').expect(401);
    expect(await AdminSession.count({ adminUserId: id })).toBe(0);
  });
});

describe('giving out jobs', () => {
  it('puts a waiting job in a free rider’s hands, tells them and writes it down', async () => {
    await online();
    const { order, job } = await offer();
    const ops = await staff('operations');
    const d = (await ops.get('/v1/admin/dispatch').expect(200)).body;
    const row = d.jobs.find((j: { id: string }) => j.id === job.id);
    expect(row.riders.find((r: { id: string }) => r.id === kevin.id)).toMatchObject({ cannot: null });
    const done = await ops.post(`/v1/admin/dispatch/${job.id}/assign`, { riderId: kevin.id, reason });
    expect(done.body).toEqual({ ok: true });
    await settled();
    expect(await Job.findById(job.id).orFail()).toMatchObject({ status: 'accepted', riderId: kevin.id });
    expect(await Order.findById(order.id).orFail()).toMatchObject({
      status: 'rider_assigned',
      riderId: kevin.id,
    });
    expect((await Rider.findById(kevin.id).orFail()).status).toBe('on_delivery');
    expect(await AuditLog.findOne({ action: /Gave a job/ }).orFail()).toMatchObject({ reason });
    await ops.post(`/v1/admin/dispatch/${job.id}/assign`, { riderId: kevin.id, reason }).expect(409);
  });
  it('refuses a rider who is offline or said no, and changes nothing', async () => {
    const ops = await staff('operations');
    const { order, job } = await offer({ declinedBy: [kevin.id] });
    await Rider.updateOne({ id: kevin.id }, { $set: { status: 'offline' } });
    await ops.post(`/v1/admin/dispatch/${job.id}/assign`, { riderId: kevin.id, reason }).expect(409);
    await online();
    await ops.post(`/v1/admin/dispatch/${job.id}/assign`, { riderId: kevin.id, reason }).expect(409);
    expect((await Order.findById(order.id).orFail()).status).toBe('ready');
    expect((await Rider.findById(kevin.id).orFail()).status).toBe('online');
  });
  it('is only for those with that permission', async () => {
    const { job } = await offer();
    for (const role of ['support', 'finance', 'read_only', 'analyst', 'marketing'] as const)
      expect(
        (await (await staff(role)).post(`/v1/admin/dispatch/${job.id}/assign`, { riderId: kevin.id, reason }))
          .status,
        role,
      ).toBe(403);
  });
});

describe('a refund support asks for', () => {
  const delivered = async () => {
    const order = await place();
    await Order.updateOne(
      { id: order.id },
      { $set: { status: 'delivered', paymentStatus: 'paid', deliveredAt: new Date() } },
    );
    return order;
  };
  it('waits for someone else, and moves no money', async () => {
    const order = await delivered();
    const support = await staff('support');
    await support
      .post(`/v1/admin/orders/${order.id}/recommend-refund`, { amount: 50, reason: 'Two samosas missing' })
      .expect(201);
    const refund = await Refund.findOne({ orderId: order.id }).orFail();
    expect(refund).toMatchObject({ status: 'requested', amount: 50 });
    await support
      .post(`/v1/admin/refunds/${refund.id}/decision`, { decision: 'approve', borneBy: 'kiosk', reason })
      .expect(403);
    await support
      .post(`/v1/admin/orders/${order.id}/recommend-refund`, { amount: order.total, reason })
      .expect(409);
  });
  it('can’t be decided by the person who recommended it', async () => {
    const order = await delivered();
    const boss = await staff('super_admin');
    await boss.post(`/v1/admin/orders/${order.id}/recommend-refund`, { amount: 50, reason }).expect(201);
    const refund = await Refund.findOne({ orderId: order.id }).orFail();
    const decide = { decision: 'approve', borneBy: 'kiosk', reason };
    await boss.post(`/v1/admin/refunds/${refund.id}/decision`, decide).expect(403);
    await boss
      .post(`/v1/admin/refunds/${refund.id}/decision`, { decision: 'decline', note: reason })
      .expect(403);
    expect((await Refund.findById(refund.id).orFail()).status).toBe('requested');
  });
  it('is not for a role without tickets', async () => {
    const order = await delivered();
    await (
      await staff('operations', 'ops')
    )
      .post(`/v1/admin/orders/${order.id}/recommend-refund`, { amount: 5, reason })
      .expect((r) => expect([201, 403]).toContain(r.status));
    await (
      await staff('read_only')
    )
      .post(`/v1/admin/orders/${order.id}/recommend-refund`, { amount: 5, reason })
      .expect(403);
  });
});

describe('a campaign KIOSK pays for', () => {
  const body = (budget: number) => ({
    code: `TEST${budget}`,
    name: 'A test offer',
    type: 'fixed',
    value: 50,
    budget,
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
  });
  it('starts at once when it is small, and waits for a second person when it is large', async () => {
    const marketing = await staff('marketing');
    await marketing.post('/v1/admin/promotions', body(1000)).expect(201);
    expect(await Promotion.exists({ code: 'TEST1000', active: true })).toBeTruthy();
    const res = await marketing.post('/v1/admin/promotions', body(50_000)).expect(201);
    expect(res.body.waiting).toBeTruthy();
    expect(await Promotion.exists({ code: 'TEST50000' })).toBeFalsy();
    const ask = await Approval.findOne({ kind: 'promotion' }).orFail();
    await marketing.post(`/v1/admin/requests/${ask.id}`, { approve: true, note: reason }).expect(403);
    const finance = await staff('finance');
    expect((await board(finance)).approvals.map((a) => a.id)).toContain(ask.id);
    await finance.post(`/v1/admin/requests/${ask.id}`, { approve: true, note: reason }).expect(200);
    expect(await Promotion.exists({ code: 'TEST50000', active: true })).toBeTruthy();
  });
});

describe('the pages behind the dashboards', () => {
  it('lists replies and calls together, newest first', async () => {
    const support = await staff('support');
    const account = (await rows<{ id: string }>(sql`select id from accounts limit 1`))[0]!.id;
    const ticket = await Ticket.create({ accountId: account, message: 'Where is my order?' });
    await support
      .post(`/v1/admin/support/${ticket.id}`, { action: 'reply', text: 'It is on its way.' })
      .expect(200);
    const { body } = await support.get('/v1/admin/communications').expect(200);
    expect(body.rows[0]).toMatchObject({ text: 'It is on its way.', how: 'Ticket reply' });
    expect(
      (await support.get('/v1/admin/communications?q=nothing%20like%20this').expect(200)).body.total,
    ).toBe(0);
  });
  it('names a business with something open, and nobody else', async () => {
    const order = await place();
    const by = await staff('verification');
    const ids = async () =>
      (await by.get('/v1/admin/business-issues').expect(200)).body.rows.map((r: { id: string }) => r.id);
    const before = await ids();
    await Ticket.create({
      accountId: order.customerId,
      orderId: order.id,
      kind: 'dispute',
      message: 'It was cold',
    });
    expect(await ids()).toEqual(expect.arrayContaining([shop.id]));
    expect(before.length).toBeLessThanOrEqual((await ids()).length);
    expect(value(await board(by), 'businesses_issues')).toBe((await ids()).length);
  });
  it('counts groups of customers without saying who', async () => {
    const { body } = await (await staff('marketing')).get('/v1/admin/segments').expect(200);
    expect(body.segments[0]).toMatchObject({ key: 'every' });
    expect(body.segments[0].people).toBe(
      (
        await rows<{ n: number }>(
          sql`select count(*)::int as n from accounts where deletion_requested_at is null`,
        )
      )[0]!.n,
    );
    expect(JSON.stringify(body)).not.toMatch(/Amina|\+254/);
  });
  it('compares riders’ cash with the ledger', async () => {
    const { body } = await (await staff('finance')).get('/v1/admin/finance/cash').expect(200);
    const before = body.held;
    await Rider.updateOne({ id: kevin.id }, { $inc: { cashInHand: 500 } });
    const after = (await (await staff('finance', 'second')).get('/v1/admin/finance/cash').expect(200)).body;
    expect(after.held).toBe(before + 500);
    expect(after.books).toBe(body.books);
  });
});
