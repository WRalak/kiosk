import type { Role } from '@kiosk/shared-types';
import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Session } from '../src/models/identity';
import { notify } from '../src/services/notify';
import {
  businessForm,
  createOrder,
  openRole,
  riderForm,
  settled,
  signIn,
  testDeps,
  type TestDeps,
} from './helpers';

const phone = '0712345678';
const token = (name: string) => `ExponentPushToken[${name.padEnd(12, '0')}]`;
let deps: TestDeps;
let app: Express;
let pushed: { to: string; title: string }[];
beforeEach(() => {
  deps = testDeps();
  pushed = [];
  deps.push = async (to, { title }) => {
    pushed.push({ to, title });
    return 'sent';
  };
  app = createApp(deps);
});
const open = (role: Role) => signIn(app, phone, 'Amina Hassan', role);
/** One route that belongs to each role. */
const OWN = { customer: '/v1/customer/orders', business: '/v1/business/me', rider: '/v1/rider/me' } as const;

describe('one account in three apps', () => {
  it('keeps each app to its own routes, whatever else the account may do', async () => {
    const owner = await signIn(app, phone);
    await openRole(owner, businessForm);
    await openRole(owner, riderForm);
    for (const role of ['customer', 'business', 'rider'] as const) {
      const it = await open(role);
      expect(it.me.activeRole).toBe(role);
      for (const [other, path] of Object.entries(OWN))
        await it.call('get', path).expect(other === role ? 200 : 403);
    }
  });

  it('never lets an app change role, or apply for or approve another one', async () => {
    const owner = await signIn(app, phone);
    await openRole(owner, businessForm);
    const shopper = await open('customer');
    const { body } = await shopper.call('post', '/v1/me/role', { role: 'business' }).expect(403);
    expect(body.error.code).toBe('OTHER_APP');
    await shopper.call('post', '/v1/me/applications', riderForm).expect(403);
    await shopper.call('post', '/v1/me/applications/rider/test-approve').expect(403);
    await shopper.call('get', OWN.business).expect(403);
    expect((await Session.findOne({ app: 'customer' }).orFail()).activeRole).toBe('customer');
  });

  it('opens nothing by naming an app: the application still has to be approved', async () => {
    const rider = await open('rider');
    expect(rider.me.activeRole).toBe('rider');
    await rider.call('get', OWN.rider).expect(403);
    await rider.call('post', '/v1/me/role', { role: 'rider' }).expect(403);
    await rider.call('post', '/v1/me/applications', riderForm).expect(201);
    const { body } = await rider.call('get', OWN.rider).expect(403);
    expect(body.error.code).toBe('ROLE_PENDING');
    await rider.call('post', '/v1/me/applications/rider/test-approve').expect(200);
    await rider.call('get', OWN.rider).expect(200);
    await rider.call('get', OWN.customer).expect(403);
    await request(app).post('/v1/auth/verify').send({ phone, code: '246810', app: 'admin' }).expect(400);
  });

  it('refuses files that belong to another app', async () => {
    const file = { contentType: 'image/jpeg', size: 1000 };
    const upload = async (role: Role, purpose: string) =>
      (await (await open(role)).call('post', '/v1/uploads', { ...file, purpose })).status;
    expect(await upload('customer', 'document')).toBe(404);
    expect(await upload('customer', 'product')).toBe(404);
    expect(await upload('rider', 'product')).toBe(404);
    expect(await upload('customer', 'proof')).toBe(404);
    // A shop hands over its own deliveries and collections, so it can send a photo too.
    expect(await upload('business', 'proof')).toBe(201);
  });

  it('hides one customer’s order from the other apps of the same person', async () => {
    const owner = await signIn(app, phone);
    const { roles } = await openRole(owner, businessForm);
    const shopId = roles.find((r) => r.role === 'business')!.business!.id;
    const stranger = await signIn(app, '0700000001', 'Someone Else', 'customer');
    const order = await createOrder(shopId, stranger.me.id);
    const mine = await open('customer');
    await mine.call('get', `/v1/customer/orders/${order.id}`).expect(404);
    const rider = await open('rider');
    await rider.call('get', `/v1/customer/orders/${order.id}`).expect(403);
  });
});

describe('notifications', () => {
  it('reach only the app they are about, and SMS only when that app can’t be reached', async () => {
    const shopper = await open('customer');
    const shop = await open('business');
    await shopper.call('put', '/v1/me/push', { token: token('customer') }).expect(200);
    expect((await shop.call('get', '/v1/me').expect(200)).body.push).toBe(false);
    await shop.call('put', '/v1/me/push', { token: token('business') }).expect(200);
    await settled();
    pushed = [];
    const send = async (to: Role) => {
      const { accountId } = await Session.findOne().orFail();
      await notify(deps, [accountId], { title: to, body: `For ${to}` }, { to, sms: true });
    };
    await send('customer');
    await send('business');
    expect(pushed).toEqual([
      { to: token('customer'), title: 'customer' },
      { to: token('business'), title: 'business' },
    ]);
    expect(deps.sent.filter((s) => s.message.startsWith('KIOSK: For'))).toEqual([]);
    await send('rider');
    expect(deps.sent.at(-1)!.message).toBe('KIOSK: For rider');
  });

  it('forget an address that no longer works, and use SMS', async () => {
    const shopper = await open('customer');
    await shopper.call('put', '/v1/me/push', { token: token('old') }).expect(200);
    deps.push = async () => 'gone';
    const { accountId } = await Session.findOne().orFail();
    await notify(deps, [accountId], { title: 'x', body: 'Hello' }, { to: 'customer', sms: true });
    expect(deps.sent.at(-1)!.message).toBe('KIOSK: Hello');
    expect((await shopper.call('get', '/v1/me').expect(200)).body.push).toBe(false);
  });

  it('stop for the person before when a phone changes hands', async () => {
    const before = await open('customer');
    await before.call('put', '/v1/me/push', { token: token('phone') }).expect(200);
    const after = await signIn(app, '0700000001', 'Someone Else', 'customer');
    await after.call('put', '/v1/me/push', { token: token('phone') }).expect(200);
    expect((await before.call('get', '/v1/me').expect(200)).body.push).toBe(false);
  });
});
