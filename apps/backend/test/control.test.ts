import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { DocOf } from '../src/database/model';
import { transaction } from '../src/db';
import { AdminUser, Approval, AuditLog } from '../src/models/admin';
import { Broadcast, BroadcastCopy, Consent } from '../src/models/care';
import { Address } from '../src/models/commerce';
import { ConfigVersion, Payout } from '../src/models/finance';
import { Job } from '../src/models/delivery';
import { Account, Session } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { RiderShift } from '../src/models/ops';
import { Payment, Refund, Ticket } from '../src/models/payments';
import { seed } from '../src/seed';
import { runBroadcasts } from '../src/services/broadcast';
import { configAt } from '../src/services/config';
import { dayStart } from '../src/services/finance';
import { completeOrder } from '../src/services/orders';
import { createAdmin, oneIsEnough, settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

type Login = Awaited<ReturnType<typeof createAdmin>>;
type Role = Parameters<typeof createAdmin>[1];
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
let kevin: DocOf<typeof Rider>;
const sessionOf = (login: Login) => login.signIn(app);
const staff = async (role: Role, who?: string) => sessionOf(await createAdmin(deps, role, who));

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

const attempt = async (extra: object = {}, by = amina) => {
  const samosa = await Product.findOne({ name: 'Beef Samosa ×3' }).orFail();
  return by.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items: [{ productId: samosa.id, qty: 4 }],
    fulfilment: 'delivery',
    addressId: (await Address.findOne().orFail()).id,
    paymentMethod: 'cash',
    ...extra,
  });
};
const place = async (extra: object = {}) => {
  const res = await attempt(extra);
  expect(res.status).toBe(201);
  return Order.findById(res.body.id).orFail();
};
const deliver = async (order: { id: string }) => {
  await Order.updateOne(
    { id: order.id },
    { $set: { status: 'on_the_way', deliveryMode: 'kiosk_rider', riderId: kevin.id } },
  );
  return transaction((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
};
const reason = 'Agreed on the phone';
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

describe('two people', () => {
  const fee = { value: { bands: [{ upTo: null, fee: 30 }] }, note: reason };
  const ask = async (who: Awaited<ReturnType<typeof staff>>) =>
    (await who.put('/v1/admin/settings/serviceFee', fee).expect(200)).body.waiting as string;
  const decide = (who: Awaited<ReturnType<typeof staff>>, id: string, approve = true) =>
    who.post(`/v1/admin/requests/${id}`, { approve, note: 'Checked against the plan' });

  it('changes a price only once somebody else agrees, and nobody can agree with themselves', async () => {
    const boss = await staff('super_admin');
    const other = await staff('super_admin', 'other');
    const before = (await configAt('serviceFee')).bands;
    const id = await ask(boss);
    expect((await configAt('serviceFee')).bands).toEqual(before);
    // The same thing can't be asked for twice.
    await boss.put('/v1/admin/settings/serviceFee', fee).expect(409);

    const own = await decide(boss, id).expect(403);
    expect(own.body.error.message).toContain('someone else');
    expect(await AuditLog.count({ outcome: 'denied', approvalId: id })).toBe(1);
    expect((await configAt('serviceFee')).bands).toEqual(before);

    const both = await Promise.all([decide(other, id), decide(other, id)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await configAt('serviceFee')).bands).toEqual([{ upTo: null, fee: 30 }]);
    // The change itself names the request that allowed it.
    expect(await AuditLog.count({ approvalId: id, action: /^Changed/ })).toBe(1);
  });

  it('runs out, can be refused, and can be taken back', async () => {
    const boss = await staff('super_admin');
    const other = await staff('super_admin', 'other');
    const late = await ask(boss);
    await Approval.updateOne({ id: late }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await decide(other, late).expect(409);
    const no = await ask(boss);
    await decide(other, no, false).expect(200);
    await decide(other, no).expect(409);
    const back = await ask(boss);
    await other.post(`/v1/admin/requests/${back}/withdraw`, { reason }).expect((r) => {
      expect(r.status).toBeGreaterThanOrEqual(400);
    });
    await boss.post(`/v1/admin/requests/${back}/withdraw`, { reason }).expect(200);
    await decide(other, back).expect(409);
    expect((await configAt('serviceFee')).bands).not.toEqual([{ upTo: null, fee: 30 }]);
  });

  it('can’t be got round by setting up a second sign-in for yourself', async () => {
    const boss = await createAdmin(deps, 'super_admin');
    const puppet = await createAdmin(deps, 'super_admin', 'puppet');
    await AdminUser.updateOne({ id: puppet.user.id }, { $set: { madeBy: boss.user.id } });
    const [a, b] = [await sessionOf(boss), await sessionOf(puppet)];
    await decide(b, await ask(a)).expect(403);
  });

  it('keeps the roles that can’t approve out, and drops what a leaver asked for', async () => {
    const boss = await createAdmin(deps, 'super_admin');
    const id = await ask(await sessionOf(boss));
    // Finance may approve, but not prices, because it can't change prices itself.
    await decide(await staff('finance'), id).expect(403);
    await decide(await staff('support'), id).expect(403);
    await AdminUser.updateOne({ id: boss.user.id }, { $set: { active: false, status: 'suspended' } });
    const res = await decide(await staff('super_admin', 'other'), id).expect(409);
    expect(res.body.error.code).toBe('ASKER_GONE');
  });

  it('holds a big refund until a second person agrees, and pays it once', async () => {
    await ConfigVersion.create({
      key: 'approvals',
      value: { ...(await configAt('approvals')), refundOver: 100 },
      effectiveFrom: new Date(),
      by: 'test',
    });
    const order = await deliver(await place());
    await amina
      .call('post', '/v1/customer/refunds', { orderId: order.id, amount: 200, reason: 'One was missing' })
      .expect(201);
    const refund = await Refund.findOne().orFail();
    const boss = await staff('operations');
    const res = await boss
      .post(`/v1/admin/refunds/${refund.id}/decision`, { decision: 'approve', borneBy: 'kiosk', reason })
      .expect(200);
    expect(await Refund.findById(refund.id)).toMatchObject({ status: 'requested' });
    await decide(await staff('finance'), res.body.waiting).expect(200);
    expect(await Refund.findById(refund.id)).toMatchObject({ status: 'paid', amount: 200 });
  });
});

describe('permissions', () => {
  it('can be changed by the owner, take effect at once, and never past what a role may have', async () => {
    const boss = await staff('super_admin');
    const support = await staff('support');
    const { body } = await boss.get('/v1/admin/permissions').expect(200);
    const now = body.roles.find((r: { role: string }) => r.role === 'support');
    await support.get('/v1/admin/refunds').expect(200);
    const less = {
      sections: now.sections.filter((s: string) => s !== 'refunds'),
      powers: now.powers,
      reason,
    };
    const asked = await boss.put('/v1/admin/permissions/support', less).expect(200);
    await support.get('/v1/admin/refunds').expect(200);
    const other = await staff('super_admin', 'other');
    await other.post(`/v1/admin/requests/${asked.body.waiting}`, { approve: true, note: reason }).expect(200);
    await support.get('/v1/admin/refunds').expect(403);

    // Nobody can be handed the power over staff, and an analyst never gets named people.
    const more = (role: string, extra: object) =>
      boss.put(`/v1/admin/permissions/${role}`, { sections: ['overview'], powers: [], reason, ...extra });
    await more('operations', { powers: ['staff'] }).expect((r) =>
      expect(r.status).toBeGreaterThanOrEqual(400),
    );
    await more('analyst', { sections: ['overview', 'customers'] }).expect((r) =>
      expect(r.status).toBeGreaterThanOrEqual(400),
    );
    await more('super_admin', {}).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
  });

  it('keep an analyst to totals, in every answer', async () => {
    await deliver(await place());
    const analyst = await staff('analyst');
    const pulse = await analyst.get('/v1/admin/overview').expect(200);
    const growth = await analyst.get('/v1/admin/growth').expect(200);
    const feed = await analyst.get('/v1/admin/feed').expect(200);
    const search = await analyst.get('/v1/admin/search?q=Amina').expect(200);
    expect(pulse.body.metrics.map((m: { key: string }) => m.key)).toContain('gmv');
    expect(feed.body.events).toEqual([]);
    expect(search.body.results).toEqual([]);
    const said = JSON.stringify([pulse.body, growth.body]);
    for (const secret of ['Amina', '712345678', '0712']) expect(said).not.toContain(secret);
  });
});

describe('private details', () => {
  it('are hidden until someone gives a reason, and every look is written down', async () => {
    const support = await staff('support');
    const person = await Account.findOne({ phone: '254712345678' }).orFail();
    const page = await support.get(`/v1/admin/customers/${person.id}`).expect(200);
    expect(JSON.stringify(page.body)).not.toContain('712345678');
    const look = (body: object) =>
      support.post('/v1/admin/reveal', { kind: 'customer', id: person.id, ...body });
    await look({}).expect(400);
    expect(await AuditLog.count({ sensitive: true })).toBe(0);
    const { body } = await look({ reason: 'Calling about K-1001' }).expect(200);
    expect(JSON.stringify(body.fields)).toMatch(/0712 ?345 ?678/);
    expect(await AuditLog.find({ sensitive: true })).toMatchObject([
      { subjectKind: 'customer', subjectId: person.id, reason: 'Calling about K-1001', outcome: 'ok' },
    ]);
    // What was seen isn't copied into the record of seeing it.
    expect(JSON.stringify(await AuditLog.find({ sensitive: true }))).not.toContain('345');
    await (
      await staff('finance')
    )
      .post('/v1/admin/reveal', { kind: 'customer', id: person.id, reason })
      .expect(403);
  });

  it('stay out of lists and search', async () => {
    await place();
    const boss = await staff('super_admin');
    for (const path of ['customers', 'riders', 'orders', 'transactions', 'support', 'search?q=0712345678']) {
      const { text } = await boss.get(`/v1/admin/${path}`).expect(200);
      // Every id is 24 letters and digits, and some hold a run that looks like a phone number.
      const found = text.replace(/"[0-9a-f]{24}"/g, '""').match(/.{0,30}(?:0?7\d{8}|2547\d{8}).{0,10}/);
      expect([path, found?.[0]]).toEqual([path, undefined]);
    }
  });
});

describe('the audit trail', () => {
  it('keeps before, after, why, who and where from, and can’t be changed', async () => {
    const boss = await staff('operations');
    await boss
      .post(`/v1/admin/riders/${kevin.id}/suspend`, { suspended: true, reason: 'Expired licence' })
      .expect(200);
    const [row] = await AuditLog.find({ subjectKind: 'rider' });
    expect(row).toMatchObject({
      actor: 'operations@kiosk.co.ke',
      reason: 'Expired licence',
      before: { suspended: false },
      after: { suspended: true },
      subjectId: kevin.id,
    });
    expect(row!.ip).toBeTruthy();
    await expect(AuditLog.updateOne({ id: row!.id }, { $set: { reason: 'x' } })).rejects.toThrow();
    const { body } = await boss.get(`/v1/admin/history?kind=rider&id=${kevin.id}`).expect(200);
    expect(body.rows).toMatchObject([{ reason: 'Expired licence' }]);
    await (await staff('finance')).get(`/v1/admin/history?kind=rider&id=${kevin.id}`).expect(403);
    const owner = await staff('super_admin');
    const found = await owner.get(`/v1/admin/audit?kind=rider&id=${kevin.id}`).expect(200);
    expect(found.body.rows).toHaveLength(1);
  });
});

describe('restrictions', () => {
  const limit = async (limits: string[], until?: Date) => {
    const boss = await staff('operations', `ops${randomUUID().slice(0, 6)}`);
    const { id } = await Account.findOne({ phone: '254712345678' }).orFail();
    return boss.post(`/v1/admin/customers/${id}/limits`, {
      limits,
      reason: 'Three false claims',
      ...(until && { until: until.toISOString() }),
    });
  };

  it('stop exactly what they name, on the server', async () => {
    expect((await limit(['cash'])).status).toBe(200);
    expect((await attempt()).body.error.code).toBe('NO_CASH');
    expect((await attempt({ paymentMethod: 'mpesa' })).status).toBe(201);
    expect((await limit(['ordering'])).status).toBe(200);
    expect((await attempt({ paymentMethod: 'mpesa' })).body.error.code).toBe('ACCOUNT_RESTRICTED');
    await amina.call('get', '/v1/customer/orders').expect(200);
    expect((await limit(['everything'])).status).toBe(200);
    // Signed out at once, and signing in again gets no further.
    await amina.call('get', '/v1/customer/orders').expect((r) => expect([401, 403]).toContain(r.status));
  });

  it('end by themselves on the day given', async () => {
    expect((await limit(['ordering'], new Date(Date.now() + 86_400_000))).status).toBe(200);
    expect((await attempt()).status).toBe(403);
    await Account.updateMany({}, { $set: { limitsUntil: new Date(Date.now() - 1000) } });
    expect((await attempt()).status).toBe(201);
  });

  it('and switches for the whole country hold too', async () => {
    await oneIsEnough();
    const boss = await staff('super_admin');
    const value = { ...(await configAt('features')), ordering: false, orderingNote: 'Back at 6 pm.' };
    await boss.put('/v1/admin/settings/features', { value, note: 'Flooding in town' }).expect(200);
    const res = await attempt();
    expect(res.status).toBe(503);
    expect(res.body.error.message).toBe('Back at 6 pm.');
  });
});

describe('support and safety', () => {
  it('follows a ticket from question to answer, and measures it', async () => {
    await amina
      .call('post', '/v1/me/support', { message: 'My order never came' })
      .expect((r) => expect(r.status).toBeLessThan(300));
    const support = await staff('support');
    const ticket = await Ticket.findOne({ kind: 'support', message: 'My order never came' }).orFail();
    const act = (body: object) => support.post(`/v1/admin/support/${ticket.id}`, body);
    await act({ action: 'sort', priority: 'high', topic: null }).expect(200);
    await act({ action: 'note', text: 'Rider says the gate was locked' }).expect(200);
    await act({ action: 'reply', text: 'We are calling the rider now.' }).expect(200);
    await act({ action: 'resolve', text: 'Delivered at 6' }).expect(200);
    await act({ action: 'reopen', text: 'It was the wrong food' }).expect(200);
    const { body } = await support.get(`/v1/admin/support/${ticket.id}`).expect(200);
    expect(body).toMatchObject({ status: 'open', priority: 'high', reopened: 1 });
    expect(body.firstReplyAt).not.toBeNull();
    expect(body.events.map((e: { kind: string }) => e.kind)).toEqual(
      expect.arrayContaining(['note', 'reply', 'resolved', 'reopened']),
    );
    await settled();
    // A note is for staff: it never reaches the person.
    const said = deps.sent.map((s) => s.message).join();
    expect(said).toContain('calling the rider');
    expect(said).not.toContain('gate was locked');
    const times = await support.get('/v1/admin/support-times').expect(200);
    expect(times.body).toBeTruthy();
  });

  it('opens a case, keeps its evidence, and closes it only with a decision', async () => {
    const boss = await staff('operations');
    const made = await boss
      .post('/v1/admin/cases', {
        kind: 'fraud',
        title: 'Same card, five accounts',
        summary: 'Seen on Monday',
        subjectKind: 'rider',
        subjectId: kevin.id,
      })
      .expect(201);
    const act = (body: object) => boss.post(`/v1/admin/cases/${made.body.id}`, body);
    await act({ action: 'evidence', text: 'The rider sent this' }).expect(200);
    await act({ action: 'close', outcome: 'nonsense', reason }).expect(400);
    await act({ action: 'close', outcome: 'no_action', reason: 'All five are one family' }).expect(200);
    const { body } = await boss.get(`/v1/admin/cases/${made.body.id}`).expect(200);
    expect(body).toMatchObject({ status: 'closed' });
    expect(JSON.stringify(body)).toContain('The rider sent this');
    // Opening a case punishes nobody.
    expect((await Rider.findById(kevin.id).orFail()).suspended).toBe(false);
    const record = await boss.get(`/v1/admin/riders/${kevin.id}/record`).expect(200);
    expect(record.body.cases).toHaveLength(1);
  });
});

describe('messages to many people', () => {
  const daytime = new Date(`${new Date().toISOString().slice(0, 10)}T09:00:00Z`);
  const draft = async (who: Awaited<ReturnType<typeof staff>>, extra: object = {}) =>
    (
      await who
        .post('/v1/admin/messages', {
          kind: 'announcement',
          audience: { to: 'customer' },
          texts: { en: { title: 'Rain today', body: 'Deliveries may be slow this evening.' } },
          sms: true,
          ...extra,
        })
        .expect(201)
    ).body.id as string;
  /** Written, and seen on a phone. */
  const write = async (who: Awaited<ReturnType<typeof staff>>, extra: object = {}) => {
    const id = await draft(who, extra);
    await who.post(`/v1/admin/messages/${id}/test`, { phone: '0712345678' }).expect(200);
    return id;
  };
  const promotion = { kind: 'promotion', texts: { en: { title: 'Free delivery', body: 'All weekend.' } } };

  it('go to nobody before somebody has seen a test arrive', async () => {
    const boss = await staff('operations');
    const id = await draft(boss);
    const { reach } = (await boss.get(`/v1/admin/messages/${id}`).expect(200)).body;
    const send = () => boss.post(`/v1/admin/messages/${id}/send`, { people: reach.people, reason });
    expect((await send().expect(409)).body.error.code).toBe('NOT_TESTED');
    await boss.post(`/v1/admin/messages/${id}/test`, { phone: '0712345678' }).expect(200);
    await send().expect(200);
  });

  it('go only to the number of people the sender was shown, once each', async () => {
    const boss = await staff('operations');
    const id = await write(boss);
    const { body } = await boss.get(`/v1/admin/messages/${id}`).expect(200);
    expect(body.reach.people).toBeGreaterThan(0);
    const people = body.reach.people as number;
    deps.sent.length = 0;
    const send = (n: number) => boss.post(`/v1/admin/messages/${id}/send`, { people: n, reason });
    expect((await send(people + 1)).body.error.code).toBe('COUNT_CHANGED');
    expect(deps.sent).toHaveLength(0);
    await send(people).expect(200);
    await send(people).expect(409);
    await Broadcast.updateOne({ id }, { $set: { scheduledFor: new Date(0) } });
    // People who join before it goes out are too many, also when several servers send at once.
    for (let i = 0; i < 8; i++) await signIn(app, `079900011${i}`, 'New Person');
    deps.sent.length = 0;
    await Promise.all(Array.from({ length: 6 }, () => runBroadcasts(deps, daytime)));
    await runBroadcasts(deps, daytime);
    expect(await BroadcastCopy.count({ broadcastId: id })).toBe(people);
    expect(new Set(deps.sent.map((s) => s.phone)).size).toBe(deps.sent.length);
    expect(await Broadcast.findById(id)).toMatchObject({ status: 'sent' });
  });

  it('are refused when nobody they are for can get them', async () => {
    const boss = await staff('operations');
    const id = await write(boss, { sms: false });
    const { reach } = (await boss.get(`/v1/admin/messages/${id}`).expect(200)).body;
    expect(reach).toMatchObject({ push: 0, sms: 0, nowhere: reach.people });
    const { body } = await boss
      .post(`/v1/admin/messages/${id}/send`, { people: reach.people, reason })
      .expect(409);
    expect(body.error.code).toBe('NOBODY');
    expect(await Broadcast.findById(id)).toMatchObject({ status: 'draft' });
  });

  it('are promotions only for those who said yes, and only so often', async () => {
    const boss = await staff('operations');
    const reachOf = async (id: string) => (await boss.get(`/v1/admin/messages/${id}`).expect(200)).body.reach;
    const id = await write(boss, promotion);
    expect(await reachOf(id)).toMatchObject({ people: 0 });
    const said = await amina.call('post', '/v1/me/consents', { marketing: true }).expect(200);
    expect(said.body.marketing).toBe(true);
    expect(await reachOf(id)).toMatchObject({ people: 1, tooMany: 0 });
    await amina.call('post', '/v1/me/consents', { marketing: false }).expect(200);
    expect(await reachOf(id)).toMatchObject({ people: 0 });
    // Both answers are kept.
    expect(await Consent.count()).toBe(2);
    await amina.call('post', '/v1/me/consents', { marketing: true }).expect(200);
    const { promotionsPerWeek } = await configAt('messaging');
    for (let i = 0; i < promotionsPerWeek; i++) {
      const next = await write(boss, promotion);
      await boss.post(`/v1/admin/messages/${next}/send`, { people: 1, reason }).expect(200);
      await Broadcast.updateOne({ id: next }, { $set: { scheduledFor: new Date(0) } });
      await runBroadcasts(deps, daytime);
    }
    expect(await reachOf(id)).toMatchObject({ people: 0, tooMany: 1 });
  });

  it('wait for the morning, unless something is broken', async () => {
    const boss = await staff('operations');
    const night = new Date(daytime.getTime() + 11 * 3_600_000);
    const go = async (extra: object) => {
      const id = await write(boss, extra);
      const { body } = await boss.get(`/v1/admin/messages/${id}`).expect(200);
      await boss.post(`/v1/admin/messages/${id}/send`, { people: body.reach.people, reason }).expect(200);
      await Broadcast.updateOne({ id }, { $set: { scheduledFor: new Date(0) } });
      return id;
    };
    const news = await go({});
    const outage = await go({ kind: 'outage' });
    await runBroadcasts(deps, night);
    expect(await Broadcast.findById(news)).toMatchObject({ status: 'scheduled' });
    expect(await Broadcast.findById(outage)).toMatchObject({ status: 'sent' });
  });

  it('need a second person when they are big, and can be stopped', async () => {
    await ConfigVersion.create({
      key: 'approvals',
      value: { ...(await configAt('approvals')), messageOver: 0 },
      effectiveFrom: new Date(),
      by: 'test',
    });
    const boss = await staff('super_admin');
    const id = await write(boss);
    const { body } = await boss.get(`/v1/admin/messages/${id}`).expect(200);
    const sent = await boss
      .post(`/v1/admin/messages/${id}/send`, { people: body.reach.people, reason })
      .expect(200);
    expect(sent.body.waiting).toBeTruthy();
    await runBroadcasts(deps, daytime);
    expect(await BroadcastCopy.count()).toBe(0);
    await boss.post(`/v1/admin/messages/${id}/cancel`, { reason: 'A typo' }).expect(200);
    const other = await staff('super_admin', 'other');
    await other.post(`/v1/admin/requests/${sent.body.waiting}`, { approve: true, note: reason }).expect(409);
    await runBroadcasts(deps, daytime);
    expect(await BroadcastCopy.count()).toBe(0);
  });
});

describe('pulse and growth', () => {
  it('count what is in the database, and nothing else', async () => {
    const boss = await staff('super_admin');
    const metric = async (key: string) =>
      (await boss.get('/v1/admin/overview').expect(200)).body.metrics.find(
        (m: { key: string }) => m.key === key,
      );
    const before = await metric('orders');
    const old = await place();
    await deliver(await place());
    // An hour before midnight yesterday: later than now for most of the day, so it isn't compared.
    const yesterday = new Date(dayStart(1).getTime() + 1000);
    await Order.updateOne({ id: old.id }, { $set: { createdAt: yesterday } });
    expect((await metric('orders')).now).toBe(before.now + 1);
    expect((await metric('orders')).yesterday).toBe(before.yesterday + 1);
    expect(await metric('gmv')).toMatchObject({ now: 600, money: true });
    const { body } = await boss.get('/v1/admin/growth?weeks=8').expect(200);
    expect(body.byWeek).toHaveLength(8);
    expect(body.definitions.length).toBeGreaterThan(5);
    const all = (key: string) => body.byWeek.reduce((n: number, w: Record<string, number>) => n + w[key]!, 0);
    expect([all('gmv'), all('orders')]).toEqual([1200, 2]);
    expect(body.totals.businessActivatedOf).toBeGreaterThan(0);
    expect(body.totals.businessActivated).toBeGreaterThan(0);
    expect(body.totals.riderActiveOf).toBeGreaterThan(0);
    for (const c of body.cohorts) for (const n of c.kept) expect(n).toBeLessThanOrEqual(c.size);
  });

  it('show an alert with a link to the record behind it', async () => {
    const boss = await staff('super_admin');
    const { runMonitor } = await import('../src/services/monitor');
    await Payment.create({
      amount: 300,
      phone: '254711903266',
      checkoutRequestId: `ws_${randomUUID()}`,
      mpesaReceipt: 'TLKABCDEF1',
      status: 'confirmed',
      verifiedAt: new Date(Date.now() - 3 * 3_600_000),
      createdAt: new Date(Date.now() - 3 * 3_600_000),
    });
    await runMonitor(deps);
    const { body } = await boss.get('/v1/admin/overview').expect(200);
    const all = body.alerts.flatMap((a: { records: { kind: string }[] }) => a.records);
    for (const r of all) expect(r).toMatchObject({ kind: expect.any(String), id: expect.any(String) });
    expect(body.attention.length + body.alerts.length).toBeGreaterThan(0);
  });
});

describe('the rest of the console', () => {
  it('finds every kind of record by its own number', async () => {
    const order = await place();
    const boss = await staff('super_admin');
    const find = async (q: string) =>
      (await boss.get(`/v1/admin/search?q=${encodeURIComponent(q)}`).expect(200)).body.results as {
        kind: string;
        id: string;
      }[];
    expect(await find(order.number)).toContainEqual(expect.objectContaining({ kind: 'order', id: order.id }));
    expect(await find('swahili')).toContainEqual(expect.objectContaining({ kind: 'business', id: shop.id }));
    expect(await find('KMFA 123B')).toContainEqual(expect.objectContaining({ kind: 'rider', id: kevin.id }));
    expect(await find('0712 345 678')).toContainEqual(expect.objectContaining({ kind: 'customer' }));
    expect(await find(shop.id)).toContainEqual(expect.objectContaining({ kind: 'business' }));
    expect(await find("%' or 1=1 --")).toEqual([]);
  });

  it('shows a business and a rider in full, with money only for those who may see it', async () => {
    const order = await place();
    await deliver(order);
    const hour = 3_600_000;
    await RiderShift.create([
      { riderId: kevin.id, status: 'online', at: new Date(Date.now() - 5 * hour) },
      { riderId: kevin.id, status: 'offline', at: new Date(Date.now() - 2 * hour) },
    ]);
    await Job.create({
      ...trip(order.id),
      riderId: kevin.id,
      status: 'completed',
      acceptedAt: new Date(Date.now() - hour),
      finishedAt: new Date(),
    });
    const ops = await staff('operations');
    const record = (await ops.get(`/v1/admin/businesses/${shop.id}/record`).expect(200)).body;
    expect(record.month).toMatchObject({ orders: 1, delivered: 1, sales: 600, commission: 60 });
    expect(record.payouts).toEqual([]);
    expect(record.staff.length).toBeGreaterThan(0);
    const rider = (await ops.get(`/v1/admin/riders/${kevin.id}/record`).expect(200)).body;
    expect(rider.month).toMatchObject({ trips: 1, delivered: 1, failed: 0, hoursOnline: 3 });
    expect(rider.cash).toEqual([]);
    // Those who see money get the payouts too. This once failed for them, and only for them.
    const finance = await staff('super_admin');
    const sent = {
      gross: 500,
      net: 500,
      channel: 'till' as const,
      destination: '512345',
      preparedBy: 'system:test',
      periodTo: new Date(),
    };
    await Payout.create({ ...sent, payeeType: 'business', payeeId: shop.id });
    await Payout.create({
      ...sent,
      payeeType: 'rider',
      payeeId: kevin.id,
      gross: 200,
      net: 200,
      channel: 'b2c',
    });
    for (const [path, net] of [
      [`businesses/${shop.id}`, 500],
      [`riders/${kevin.id}`, 200],
    ] as const)
      expect((await finance.get(`/v1/admin/${path}/record`).expect(200)).body.payouts).toMatchObject([
        { net },
      ]);
  });

  it('shows free riders and orders without one, to those who may see where people are', async () => {
    const order = await place();
    await Job.create(trip(order.id));
    await Rider.updateOne(
      { id: kevin.id },
      {
        $set: {
          status: 'online',
          lastLocation: { type: 'Point', coordinates: [39.72, -4.02] },
          lastSeenAt: new Date(),
        },
      },
    );
    const ops = await staff('operations');
    const { body } = await ops.get('/v1/admin/live').expect(200);
    expect(body.waiting).toEqual([
      expect.objectContaining({ orderId: order.id, order: order.number, to: 'Nyali' }),
    ]);
    expect(body.free).toEqual([expect.objectContaining({ riderId: kevin.id, lng: 39.72, lat: -4.02 })]);
    expect(await AuditLog.count({ action: 'Looked at where riders are', sensitive: true })).toBe(1);
    // An old position is where they were, not where they are.
    await Rider.updateOne({ id: kevin.id }, { $set: { lastSeenAt: new Date(Date.now() - 6 * 60_000) } });
    expect((await ops.get('/v1/admin/live')).body.free).toEqual([
      expect.objectContaining({ riderId: kevin.id, lng: null, lat: null, seenAt: expect.any(String) }),
    ]);
    await (await staff('finance')).get('/v1/admin/live').expect(403);
  });

  it('counts what needs a person for the bar at the top', async () => {
    const boss = await staff('super_admin');
    const me = async () => (await boss.get('/v1/admin/me').expect(200)).body;
    expect(await me()).toMatchObject({ requests: 0, alerts: 0 });
    await boss.put('/v1/admin/settings/serviceFee', {
      value: { bands: [{ upTo: null, fee: 30 }] },
      note: reason,
    });
    expect(await me()).toMatchObject({ requests: 1 });
  });

  it('puts a featured business first, until its day', async () => {
    const boss = await staff('operations');
    const first = async () =>
      (await request(app).get('/v1/catalog/businesses').expect(200)).body.businesses[0].id as string;
    const last = (await request(app).get('/v1/catalog/businesses').expect(200)).body.businesses.at(-1).id;
    expect(await first()).not.toBe(last);
    const until = new Date(Date.now() + 86_400_000).toISOString();
    await boss.post(`/v1/admin/businesses/${last}/feature`, { until, reason }).expect(200);
    expect(await first()).toBe(last);
    await Business.updateOne({ id: last }, { $set: { featuredUntil: new Date(Date.now() - 1000) } });
    expect(await first()).not.toBe(last);
  });

  it('reports only what it measures, and runs only work that is safe to repeat', async () => {
    const boss = await staff('super_admin');
    await boss.get('/v1/admin/businesses').expect(200);
    const { body } = await boss.get('/v1/admin/system').expect(200);
    expect(body.database.bytes).toBeGreaterThan(0);
    expect(body.answers.requests).toBeGreaterThan(0);
    expect(body.backups).toEqual({ last: null, restored: null, late: false });
    expect(body.notWatched.map((n: { name: string }) => n.name)).toContain('Redis');
    for (const { key } of body.jobs) await boss.post(`/v1/admin/health/run/${key}`).expect(200);
    await boss.post('/v1/admin/health/run/payout').expect(404);
    await boss.post('/v1/admin/health/run/constructor').expect(404);
    expect(await AuditLog.count({ action: /^Ran by hand/ })).toBe(body.jobs.length);
  });

  it('carries out a request to be forgotten only with two people', async () => {
    const boss = await staff('support');
    const person = await Account.findOne({ phone: '254712345678' }).orFail();
    const made = await boss
      .post('/v1/admin/privacy', {
        kind: 'deletion',
        accountId: person.id,
        received: 'Asked by phone, called back',
      })
      .expect(201);
    const asked = await boss
      .post(`/v1/admin/privacy/${made.body.id}`, { action: 'carry_out', reason })
      .expect(200);
    expect((await Account.findById(person.id).orFail()).deletion).toBeUndefined();
    const other = await staff('super_admin');
    await other.post(`/v1/admin/requests/${asked.body.waiting}`, { approve: true, note: reason }).expect(200);
    expect((await Account.findById(person.id).orFail()).deletion).toBeDefined();
    expect(await Session.count({ accountId: person.id })).toBe(0);
  });

  it('keeps a rate’s history, and goes back by adding, not erasing', async () => {
    await oneIsEnough();
    const boss = await staff('super_admin');
    const put = (fee: number) =>
      boss
        .put('/v1/admin/settings/serviceFee', { value: { bands: [{ upTo: null, fee }] }, note: reason })
        .expect(200);
    await put(30);
    const first = await ConfigVersion.findOne({ key: 'serviceFee' }).sort({ createdAt: -1 }).orFail();
    await put(40);
    const preview = await boss
      .post('/v1/admin/settings/serviceFee/preview', { value: { bands: [{ upTo: null, fee: 50 }] } })
      .expect(200);
    expect(preview.body.changes.length).toBeGreaterThan(0);
    expect((await configAt('serviceFee')).bands[0]!.fee).toBe(40);
    const n = await ConfigVersion.count({ key: 'serviceFee' });
    await boss
      .post('/v1/admin/settings/serviceFee/restore', { version: first.id, note: 'It was too high' })
      .expect(200);
    expect((await configAt('serviceFee')).bands[0]!.fee).toBe(30);
    expect(await ConfigVersion.count({ key: 'serviceFee' })).toBe(n + 1);
  });
});
