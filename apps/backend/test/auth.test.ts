import { TEST_OTP } from '@kiosk/shared-types';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { AuditLog } from '../src/models/admin';
import { Account, OtpCode, RateLimit, RoleGrant, Session, SignInEvent } from '../src/models/identity';
import { productionEnv, signIn, testApp, testDeps } from './helpers';

const phone = '0712345678';
const stored = '254712345678';
const post = (app: Parameters<typeof request>[0], path: string, body: object) =>
  request(app).post(path).send(body);
const codeFrom = (deps: ReturnType<typeof testDeps>) => /\d{6}/.exec(deps.sent.at(-1)!.message)![0];
const age = (seconds: number) =>
  OtpCode.updateOne({ phone: stored }, { $set: { lastSentAt: new Date(Date.now() - seconds * 1000) } });

describe('signing in', () => {
  it('gives a new number the customer role only', async () => {
    const { me, isNew } = await signIn(testApp(), phone);
    expect(isNew).toBe(true);
    expect(me).toMatchObject({ phone: stored, activeRole: 'customer' });
    expect(me.roles).toEqual([{ role: 'customer', status: 'approved', note: null, business: null }]);
  });

  it('opens the same account whichever way the number is written', async () => {
    const app = testApp();
    const first = await signIn(app, '0712345678');
    const second = await signIn(app, '+254 712 345 678');
    expect(second.me.id).toBe(first.me.id);
    expect(second.isNew).toBe(false);
  });

  it('works with the code from the SMS, once', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    await post(app, '/v1/auth/otp', { phone }).expect(200, { phone: stored, resendAfter: 30 });
    const code = codeFrom(deps);
    const tries = await Promise.all([1, 2, 3].map(() => post(app, '/v1/auth/verify', { phone, code })));
    expect(tries.map((r) => r.status).sort()).toEqual([200, 400, 400]);
  });

  it('stores codes and session tokens only as hashes', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    await post(app, '/v1/auth/otp', { phone });
    const code = codeFrom(deps);
    expect(JSON.stringify(await OtpCode.findOne().lean())).not.toContain(code);
    const res = await post(app, '/v1/auth/verify', { phone, code }).expect(200);
    expect(Buffer.from(res.body.token, 'base64url')).toHaveLength(32);
    expect(JSON.stringify(await Session.findOne().lean())).not.toContain(res.body.token);
  });

  it('allows five attempts, even when they arrive together', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    await post(app, '/v1/auth/otp', { phone });
    const code = codeFrom(deps);
    const wrong = code === '000000' ? '000001' : '000000';
    await Promise.all(Array.from({ length: 8 }, () => post(app, '/v1/auth/verify', { phone, code: wrong })));
    expect((await OtpCode.findOne())!.attempts).toBe(5);
    await post(app, '/v1/auth/verify', { phone, code }).expect(400);
  });

  it('refuses an expired code', async () => {
    const app = testApp();
    await post(app, '/v1/auth/otp', { phone });
    await OtpCode.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    await post(app, '/v1/auth/verify', { phone, code: TEST_OTP }).expect(400);
  });

  it('makes people wait 30 seconds, and stops after five codes an hour', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    const both = await Promise.all([1, 2].map(() => post(app, '/v1/auth/otp', { phone })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(deps.sent).toHaveLength(1);
    const early = await post(app, '/v1/auth/otp', { phone }).expect(429);
    expect(early.body.error.retryAfter).toBeGreaterThan(25);
    let last = 200;
    for (let i = 0; i < 5; i++) {
      await age(31);
      last = (await post(app, '/v1/auth/otp', { phone })).status;
    }
    expect(last).toBe(429);
    expect(deps.sent.length).toBeLessThanOrEqual(5);
  });

  it('creates one account when two first sign-ins race', async () => {
    const { findOrCreateAccount } = await import('../src/services/accounts');
    const results = await Promise.all([1, 2, 3].map(() => findOrCreateAccount(stored)));
    expect(new Set(results.map((r) => String(r.account._id))).size).toBe(1);
    expect(await Account.countDocuments()).toBe(1);
    expect(await RoleGrant.countDocuments()).toBe(1);
  });

  it('refuses expired, unknown and logged-out sessions', async () => {
    const app = testApp();
    await request(app).get('/v1/me').expect(401);
    await request(app)
      .get('/v1/me')
      .set('Authorization', `Bearer ${'x'.repeat(43)}`)
      .expect(401);
    const a = await signIn(app, phone);
    await a.call('get', '/v1/me').expect(200);
    await a.call('post', '/v1/auth/logout').expect(200);
    await a.call('get', '/v1/me').expect(401);
    const b = await signIn(app, phone);
    await Session.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    await b.call('get', '/v1/me').expect(401);
  });
});

describe('sign-in protection', () => {
  const device = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const number = (n: number) => `0700${String(n).padStart(6, '0')}`;
  const send = (app: Parameters<typeof request>[0], path: string, body: object, id?: number) =>
    request(app)
      .post(`/v1/auth/${path}`)
      .set(id === undefined ? {} : { 'X-Device-Id': device(id) })
      .send(body);
  const codes = (n: number, kind: 'sent' | 'verified' | 'wrong_code', extra: object = {}) =>
    SignInEvent.insertMany(
      Array.from({ length: n }, (_, i) => ({
        kind,
        phoneHash: `phone${i}`,
        ipHash: 'elsewhere',
        at: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        ...extra,
      })),
    );
  /** Fills the address's hourly count without 100 real requests. */
  const busy = async (deps: ReturnType<typeof testDeps>, app: Parameters<typeof request>[0]) => {
    await send(app, 'otp', { phone: number(0) }, 0).expect(200);
    await RateLimit.updateOne({ key: /^otp-ip/ }, { $set: { count: 500 } });
    return (await SignInEvent.findOne().orFail()).ipHash;
  };

  it('lets a crowd behind one address keep signing in', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    const ipHash = await busy(deps, app);
    await codes(200, 'sent', { ipHash });
    await codes(150, 'verified', { ipHash });
    // New number, new device, far past the address limit.
    await send(app, 'otp', { phone: number(1) }, 1).expect(200);
  });

  it('refuses unknown devices on a busy address whose codes nobody uses', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    const ipHash = await busy(deps, app);
    await codes(200, 'sent', { ipHash });
    const before = deps.sent.length;
    await send(app, 'otp', { phone: number(1) }, 1).expect(429);
    await send(app, 'otp', { phone: number(2) }).expect(429);
    expect(deps.sent).toHaveLength(before);
    expect(await AuditLog.countDocuments({ actor: 'system:sign-in', outcome: 'denied' })).toBe(1);
    // Someone who has signed in on their phone before isn't caught up in it.
    const deviceHash = deps.vault.hash('sign-in', `device:${device(7)}`);
    await codes(1, 'verified', { deviceHash });
    await send(app, 'otp', { phone: number(3) }, 7).expect(200);
  });

  it('stops one device asking for codes for many numbers', async () => {
    const app = testApp();
    for (let i = 0; i < 10; i++) await send(app, 'otp', { phone: number(i) }, 1).expect(200);
    await send(app, 'otp', { phone: number(10) }, 1).expect(429);
    // The same address with another device is fine.
    await send(app, 'otp', { phone: number(11) }, 2).expect(200);
  });

  it('stops one device guessing codes, whichever number it tries', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    const deviceHash = deps.vault.hash('sign-in', `device:${device(1)}`);
    await codes(24, 'wrong_code', { deviceHash });
    await send(app, 'otp', { phone }, 1).expect(200);
    await send(app, 'verify', { phone, code: '000000' }, 1).expect(400);
    await send(app, 'verify', { phone, code: TEST_OTP }, 1).expect(429);
  });

  it('protects a number under attack without locking its owner out', async () => {
    const deps = testDeps();
    const app = createApp(deps);
    await send(app, 'otp', { phone }, 1).expect(200);
    await send(app, 'verify', { phone, code: TEST_OTP }, 1).expect(200);
    const phoneHash = deps.vault.hash('sign-in', `phone:${stored}`);
    await codes(30, 'wrong_code', { phoneHash });
    await send(app, 'otp', { phone }, 2).expect(429);
    await send(app, 'otp', { phone }, 1).expect(200);
    await send(app, 'verify', { phone, code: TEST_OTP }, 1).expect(200);
  });

  it('keeps no numbers, devices or addresses in the clear, and forgets a deleted account', async () => {
    const app = testApp();
    await send(app, 'otp', { phone }, 1).expect(200);
    const { body } = await send(app, 'verify', { phone, code: TEST_OTP }, 1).expect(200);
    const rows = await SignInEvent.find().lean();
    expect(rows.map((r) => r.kind)).toEqual(['sent', 'verified']);
    expect(JSON.stringify(rows)).not.toMatch(/254712345678|00000000-0000|127\.0\.0\.1/);
    await request(app)
      .delete('/v1/me')
      .set('Authorization', `Bearer ${body.token}`)
      .send({ confirmPhone: phone })
      .expect(200);
    expect(await SignInEvent.countDocuments()).toBe(0);
  });
});

describe('production', () => {
  const production = (overrides = {}) => {
    const deps = testDeps(overrides, productionEnv);
    return { deps, app: createApp(deps) };
  };

  it('refuses the test code but accepts the real one', async () => {
    const { deps, app } = production();
    await post(app, '/v1/auth/otp', { phone });
    // One in a million: the random code is the test code.
    if (codeFrom(deps) === TEST_OTP) return;
    await post(app, '/v1/auth/verify', { phone, code: TEST_OTP }).expect(400);
    await post(app, '/v1/auth/verify', { phone, code: codeFrom(deps) }).expect(200);
  });

  it('accepts a review login until it expires, without sending an SMS', async () => {
    const login = (expiresAt: string) =>
      production({ REVIEW_LOGINS: JSON.stringify([{ phone, code: '135790', expiresAt }]) });
    const live = login(new Date(Date.now() + 60_000).toISOString());
    await post(live.app, '/v1/auth/otp', { phone }).expect(200);
    expect(live.deps.sent).toHaveLength(0);
    await post(live.app, '/v1/auth/verify', { phone, code: '135790' }).expect(200);

    const over = login('2020-01-01T00:00:00Z');
    await post(over.app, '/v1/auth/otp', { phone }).expect(200);
    if (codeFrom(over.deps) === '135790') return;
    await post(over.app, '/v1/auth/verify', { phone, code: '135790' }).expect(400);
  });
});
