import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { AuditLog } from '../src/models/admin';
import { Account, Session } from '../src/models/identity';
import { signIn, settled, testDeps, type TestDeps } from './helpers';

const phone = '0712345678';
const push = 'ExponentPushToken[abcdefghij1234567890]';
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
const refresh = (refreshToken: string) => request(app).post('/v1/auth/refresh').send({ refreshToken });
const me = (token: string) => request(app).get('/v1/me').set('Authorization', `Bearer ${token}`);

describe('sign-in keys', () => {
  it('last minutes, and are swapped without signing in again or lasting past 30 days', async () => {
    const a = await signIn(app, phone);
    const before = (await Session.findOne().orFail()).expiresAt;
    await Session.updateOne({}, { $set: { accessExpiresAt: new Date(Date.now() - 1) } });
    await me(a.token).expect(401);
    const { body } = await refresh(a.refreshToken).expect(200);
    expect(body.token).not.toBe(a.token);
    await me(body.token).expect(200);
    await me(a.token).expect(401);
    const session = await Session.findOne().orFail();
    expect(session.expiresAt).toEqual(before);
    expect(JSON.stringify(session)).not.toContain(body.refreshToken);
    expect(session.accessExpiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);

    await Session.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    await refresh(body.refreshToken).expect(401);
  });

  it('survive an answer lost on a bad network', async () => {
    const a = await signIn(app, phone);
    await refresh(a.refreshToken).expect(200); // never arrives
    const { body } = await refresh(a.refreshToken).expect(200);
    await me(body.token).expect(200);
  });

  it('end the session, and are written down, when an old one is used again', async () => {
    const a = await signIn(app, phone);
    const { body } = await refresh(a.refreshToken).expect(200);
    await me(body.token).expect(200);
    await refresh(a.refreshToken).expect(401);
    await me(body.token).expect(401);
    await refresh(body.refreshToken).expect(401);
    expect(await AuditLog.countDocuments({ action: /old sign-in key/ })).toBe(1);
  });

  it('give one working pair when several requests swap together', async () => {
    const a = await signIn(app, phone);
    const tries = await Promise.all([1, 2, 3, 4].map(() => refresh(a.refreshToken)));
    const good = tries.filter((r) => r.status === 200);
    expect(good.length).toBeGreaterThan(0);
    const live = await Promise.all(good.map((r) => me(r.body.token)));
    expect(live.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('refuse nonsense, and an access key used as a refresh key', async () => {
    const a = await signIn(app, phone);
    await refresh('x'.repeat(43)).expect(401);
    await refresh(a.token).expect(401);
    await request(app)
      .post('/v1/auth/refresh')
      .send({ refreshToken: { $ne: '' } })
      .expect(400);
    await me(a.refreshToken).expect(401);
  });
});

describe('signing out', () => {
  it('ends the refresh key and that phone’s notifications', async () => {
    const a = await signIn(app, phone);
    await a.call('put', '/v1/me/push', { token: push }).expect(200);
    await a.call('post', '/v1/auth/logout').expect(200);
    await refresh(a.refreshToken).expect(401);
    expect((await Account.findOne().orFail()).pushToken).toBeUndefined();
  });

  it('leaves another phone’s notifications alone', async () => {
    const a = await signIn(app, phone);
    const b = await signIn(app, phone);
    await b.call('put', '/v1/me/push', { token: push }).expect(200);
    await a.call('post', '/v1/auth/logout').expect(200);
    expect((await Account.findOne().orFail()).pushToken).toBe(push);
  });

  it('of every other phone keeps only this one, and touches nobody else', async () => {
    const [a, b] = [await signIn(app, phone), await signIn(app, phone)];
    const other = await signIn(app, '0700000001');
    const { body } = await a.call('post', '/v1/auth/logout-others').expect(200);
    expect(body.signedOut).toBe(1);
    await a.call('get', '/v1/me').expect(200);
    await b.call('get', '/v1/me').expect(401);
    await other.call('get', '/v1/me').expect(200);
  });
});

it('tells the phone already in use when an unknown one signs in', async () => {
  const a = await signIn(app, phone);
  await a.call('put', '/v1/me/push', { token: push }).expect(200);
  await signIn(app, phone);
  await settled();
  expect(pushed).toEqual([{ to: push, title: 'New sign-in to KIOSK' }]);
});
