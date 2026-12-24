import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { AuditLog } from '../src/models/admin';
import { Account, RoleGrant, Session } from '../src/models/identity';
import { Business, Rider, Staff } from '../src/models/marketplace';
import { purgeDeletedAccounts } from '../src/services/purge';
import {
  businessForm,
  createOrder,
  joinStaff,
  openRole,
  productionEnv,
  riderForm,
  signIn,
  testApp,
  testDeps,
} from './helpers';

let app = testApp();
beforeEach(() => {
  app = testApp();
});

describe('applying for a role', () => {
  it('starts as pending, and a pending role can’t be opened', async () => {
    const user = await signIn(app, '0712000001');
    const applied = await user.call('post', '/v1/me/applications', businessForm).expect(201);
    expect(applied.body.roles).toContainEqual(
      expect.objectContaining({ role: 'business', status: 'pending' }),
    );
    expect((await Business.findOne())!.toObject()).toMatchObject({
      status: 'pending',
      open: false,
    });

    const refused = await user.call('post', '/v1/me/role', { role: 'business' }).expect(403);
    expect(refused.body.error.code).toBe('ROLE_PENDING');
    await user.call('get', '/v1/business/me').expect(403);
    await user.call('post', '/v1/me/applications', businessForm).expect(409);
  });

  it('gives a client no way to grant itself a role', async () => {
    const user = await signIn(app, '0712000001');
    for (const extra of [
      { status: 'approved' },
      { staffRole: 'owner' },
      { businessId: 'a'.repeat(24) },
      { commissionPct: 0 },
    ])
      await user.call('post', '/v1/me/applications', { ...businessForm, ...extra }).expect(400);
    await user.call('patch', '/v1/me', { name: 'Amina', activeRole: 'business' }).expect(400);
    await user.call('patch', '/v1/me', { roles: [{ role: 'rider', status: 'approved' }] }).expect(400);
    await user.call('post', '/v1/me/role', { role: 'rider' }).expect(403);
    await user.call('post', '/v1/me/role', { role: 'super_admin' }).expect(400);
    expect(await RoleGrant.countDocuments({ role: { $ne: 'customer' } })).toBe(0);
  });

  it('creates one application when two arrive together', async () => {
    const user = await signIn(app, '0712000001');
    const results = await Promise.all(
      [1, 2, 3].map(() => user.call('post', '/v1/me/applications', businessForm)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await Business.countDocuments()).toBe(1);
  });

  it('checks the form', async () => {
    const user = await signIn(app, '0712000001');
    await user.call('post', '/v1/me/applications', { ...businessForm, kraPin: '123' }).expect(400);
    await user.call('post', '/v1/me/applications', { ...riderForm, plate: undefined }).expect(400);
    await user
      .call('post', '/v1/me/applications', { ...riderForm, vehicle: 'bicycle', plate: undefined })
      .expect(201);
  });

  it('refuses the test-only approval in production', async () => {
    const user = await signIn(app, '0712000001');
    await user.call('post', '/v1/me/applications', riderForm).expect(201);
    // Same database and pepper, so the session is valid; only the environment differs.
    await request(createApp(testDeps({}, productionEnv)))
      .post('/v1/me/applications/rider/test-approve')
      .set('Authorization', `Bearer ${user.token}`)
      .expect(403);
    expect(await RoleGrant.countDocuments({ role: 'rider', status: 'approved' })).toBe(0);
  });
});

describe('role checks on every request', () => {
  it('needs the route’s role to be the active one', async () => {
    const user = await signIn(app, '0712000001');
    await openRole(user, businessForm);
    await user.call('get', '/v1/business/me').expect(200);
    await user.call('get', '/v1/rider/me').expect(403);
    await user.call('post', '/v1/me/role', { role: 'customer' }).expect(200);
    const refused = await user.call('get', '/v1/business/me').expect(403);
    expect(refused.body.error.code).toBe('WRONG_ROLE');
  });

  it('opens the last role next time, and falls back when that role has closed', async () => {
    const user = await signIn(app, '0712000001');
    await openRole(user, riderForm);
    expect((await signIn(app, '0712000001')).me.activeRole).toBe('rider');
    await RoleGrant.updateOne({ role: 'rider' }, { $set: { status: 'rejected' } });
    await user.call('get', '/v1/rider/me').expect(403);
    expect((await signIn(app, '0712000001')).me.activeRole).toBe('customer');
  });

  it('lets each staff role open only its own areas', async () => {
    const owner = await signIn(app, '0712000001');
    const businessId = (await openRole(owner, businessForm)).roles.find((r) => r.business)!.business!.id;
    const expected = {
      manager: { orders: 200, products: 200 },
      cashier: { orders: 200, products: 403 },
      order_manager: { orders: 200, products: 403 },
      inventory_manager: { orders: 403, products: 200 },
    } as const;
    let n = 2;
    for (const [role, access] of Object.entries(expected)) {
      const person = await signIn(app, `071200000${n++}`);
      await joinStaff(person, businessId, role as keyof typeof expected);
      for (const [area, status] of Object.entries(access))
        expect((await person.call('get', `/v1/business/${area}`)).status, `${role} ${area}`).toBe(status);
    }
  });

  it('closes the business to someone as soon as they leave the staff', async () => {
    const owner = await signIn(app, '0712000001');
    const businessId = (await openRole(owner, businessForm)).roles.find((r) => r.business)!.business!.id;
    const cashier = await signIn(app, '0712000002');
    await joinStaff(cashier, businessId, 'cashier');
    await cashier.call('get', '/v1/business/orders').expect(200);
    await Staff.updateOne({ accountId: cashier.me.id }, { $set: { active: false } });
    await cashier.call('get', '/v1/business/orders').expect(403);
  });

  it('never shows one business another’s orders', async () => {
    const a = await signIn(app, '0712000001');
    const b = await signIn(app, '0712000002');
    const idA = (await openRole(a, businessForm)).roles.find((r) => r.business)!.business!.id;
    await openRole(b, { ...businessForm, name: 'Tudor Bakery' });
    const order = await createOrder(idA, a.me.id, { deliveryPinHash: 'pin-hash' });
    const mine = await a.call('get', `/v1/business/orders/${order.id}`).expect(200);
    expect(JSON.stringify(mine.body)).not.toMatch(/pin/i);
    await b.call('get', `/v1/business/orders/${order.id}`).expect(404);
    expect((await b.call('get', '/v1/business/orders').expect(200)).body.orders).toEqual([]);
  });
});

describe('deleting an account', () => {
  const remove = (user: Awaited<ReturnType<typeof signIn>>, confirmPhone = '0712000001') =>
    user.call('delete', '/v1/me', { confirmPhone });

  it('signs out every device, clears the profile and frees the number', async () => {
    const phoneA = await signIn(app, '0712000001');
    const phoneB = await signIn(app, '0712000001');
    await openRole(phoneA, businessForm);
    await remove(phoneA, '0799999999').expect(400);
    await remove(phoneA).expect(200);
    await phoneA.call('get', '/v1/me').expect(401);
    await phoneB.call('get', '/v1/me').expect(401);
    expect(await Session.countDocuments()).toBe(0);
    const account = (await Account.findById(phoneA.me.id))!;
    expect(account).toMatchObject({ name: '', phone: `deleted:${phoneA.me.id}` });
    expect((await Business.findOne())!.toObject()).toMatchObject({ status: 'suspended', open: false });

    const again = await signIn(app, '0712000001');
    expect(again.isNew).toBe(true);
    expect(again.me.roles.map((r) => r.role)).toEqual(['customer']);
  });

  it('waits for orders in progress, as customer, business owner or rider', async () => {
    const owner = await signIn(app, '0712000001');
    const customer = await signIn(app, '0712000002');
    const rider = await signIn(app, '0712000003');
    const businessId = (await openRole(owner, businessForm)).roles.find((r) => r.business)!.business!.id;
    await openRole(rider, riderForm);
    const riderId = (await Rider.findOne())!._id;
    const order = await createOrder(businessId, customer.me.id, { riderId, status: 'on_the_way' });
    await remove(owner).expect(409);
    await remove(customer, '0712000002').expect(409);
    await remove(rider, '0712000003').expect(409);
    await customer.call('get', '/v1/me').expect(200);
    await order.updateOne({ status: 'delivered' });
    await remove(owner).expect(200);
    await remove(customer, '0712000002').expect(200);
    await remove(rider, '0712000003').expect(200);
  });

  it('purges the rest after 30 days, once', async () => {
    const rider = await signIn(app, '0712000001');
    await openRole(rider, riderForm);
    await remove(rider).expect(200);
    expect(await purgeDeletedAccounts(testDeps())).toBe(0);
    const later = new Date(Date.now() + 31 * 86_400_000);
    expect(await purgeDeletedAccounts(testDeps(), later)).toBe(1);
    expect((await Rider.findOne())!.plate).toBeUndefined();
    expect(await purgeDeletedAccounts(testDeps(), later)).toBe(0);
  });
});

it('keeps the audit log append-only', async () => {
  const entry = await AuditLog.create({ actor: 'a', action: 'b', target: 'c', outcome: 'ok' });
  await expect(AuditLog.updateOne({}, { action: 'x' })).rejects.toThrow('can’t be changed');
  await expect(AuditLog.deleteMany({})).rejects.toThrow('can’t be changed');
  await expect(entry.deleteOne()).rejects.toThrow('can’t be changed');
  entry.action = 'x';
  await expect(entry.save()).rejects.toThrow('can’t be changed');
});
