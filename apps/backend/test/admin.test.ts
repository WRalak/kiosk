import { ADMIN_ROLES } from '@kiosk/shared-types';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { AdminSession, AdminUser, AuditLog } from '../src/models/admin';
import { RateLimit } from '../src/models/identity';
import { freshLogin } from '../src/services/admin-auth';
import { totpAt, totpStep } from '../src/services/crypto';
import { createAdmin, signIn, testDeps } from './helpers';

const setup = () => {
  const deps = testDeps();
  return { deps, app: createApp(deps) };
};

describe('authenticator codes', () => {
  it('match the RFC 6238 test vectors', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpAt(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpAt(secret, Math.floor(2000000000 / 30))).toBe('279037');
  });
});

describe('staff sign-in', () => {
  it('needs the password, the authenticator code and the service token', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'verification');
    await admin.attempt(app, { password: 'wrong' }).expect(401);
    await admin.attempt(app, { code: '000000' }).expect(401);
    await admin.attempt(app, { email: 'nobody@kiosk.co.ke' }).expect(401);
    await admin.attempt(app).set('X-Service-Token', 'wrong').expect(401);
    const res = await admin.attempt(app).expect(200);
    expect(res.body.user.sections).toEqual([
      'overview',
      'businesses',
      'approvals',
      'categories',
      'compliance',
    ]);
    expect(await AuditLog.count({ outcome: 'failed' })).toBe(3);
  });

  it('records the browser’s address, but only on the word of the console', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'finance');
    await admin.attempt(app).set('X-Client-IP', '41.90.1.1').expect(200);
    expect((await AuditLog.findOne({ outcome: 'ok' }))!.ip).toBe('41.90.1.1');
    // Without the service token the header is ignored, so nobody can dodge the limits by changing it.
    const ask = (n: number) =>
      request(app)
        .post('/v1/auth/otp')
        .set('X-Client-IP', `41.90.2.${n}`)
        .send({ phone: `07120001${String(n).padStart(2, '0')}` });
    await ask(1).expect(200);
    await ask(2).expect(200);
    expect(await RateLimit.count({ key: /^otp-ip/ })).toBe(1);
  });

  it('shows a new key to someone who never signed in, and never again after that', async () => {
    const { deps, app } = setup();
    const { stored, password } = await freshLogin(deps.vault);
    const email = 'new@kiosk.co.ke';
    await AdminUser.create({ email, name: 'New Person', role: 'super_admin', ...stored });
    const post = (path: string, body: object) =>
      request(app)
        .post(`/v1/admin/auth/${path}`)
        .set('X-Service-Token', deps.env.ADMIN_SERVICE_TOKEN)
        .send({ email, password, ...body });
    const codeFor = (key: string) => totpAt(key, totpStep());
    await post('set-up', {}).set('X-Service-Token', 'wrong').expect(401);
    const wrong = await post('set-up', { password: 'wrong' }).expect(401);
    const first = await post('set-up', {}).expect(200);
    expect(first.body.url).toContain(`secret=${first.body.key}`);
    // A second look replaces the first key, so nobody can keep a copy that works.
    const second = await post('set-up', {}).expect(200);
    await post('sign-in', { code: codeFor(first.body.key) }).expect(401);
    await post('sign-in', { code: codeFor(second.body.key) }).expect(200);
    const late = await post('set-up', {}).expect(401);
    expect(late.body.error.message).toBe(wrong.body.error.message);
    expect(await AuditLog.count({ action: 'Was shown a new authenticator key', actor: email })).toBe(2);
    expect(JSON.stringify(await AuditLog.find({}))).not.toContain(second.body.key);
  });

  it('shows no key after a day, to an account that is set up, or once it is locked', async () => {
    const { deps, app } = setup();
    const ask = (email: string, password: string) =>
      request(app)
        .post('/v1/admin/auth/set-up')
        .set('X-Service-Token', deps.env.ADMIN_SERVICE_TOKEN)
        .send({ email, password });
    const old = await createAdmin(deps, 'finance');
    await ask(old.user.email, 'correct horse battery').expect(401);
    await old.attempt(app).expect(200);
    const { stored, password } = await freshLogin(deps.vault);
    const { id, email } = await AdminUser.create({
      email: 'n@kiosk.co.ke',
      name: 'New',
      role: 'support',
      ...stored,
    });
    await AdminUser.updateOne({ id }, { $set: { setUpUntil: new Date(Date.now() - 1) } });
    await ask(email, password).expect(401);
    await AdminUser.updateOne({ id }, { $set: { setUpUntil: stored.setUpUntil, failedAttempts: 0 } });
    await Promise.all(Array.from({ length: 7 }, () => ask(email, 'wrong')));
    await ask(email, password).expect(401);
  });

  it('needs no code only where a developer turned it off, and still needs the password', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'finance');
    const ways = (to: typeof app) =>
      request(to).get('/v1/admin/auth/ways').set('X-Service-Token', deps.env.ADMIN_SERVICE_TOKEN).expect(200);
    await admin.attempt(app, { code: undefined }).expect(401);
    expect((await ways(app)).body).toEqual({ code: true, email: false });
    const easy = createApp({
      ...deps,
      env: { ...deps.env, KIOSK_ENV: 'development', ADMIN_SKIP_CODE: true },
    });
    expect((await ways(easy)).body).toEqual({ code: false, email: false });
    await admin.attempt(easy, { code: undefined, password: 'wrong' }).expect(401);
    await admin.attempt(easy, { code: undefined }).expect(200);
    // Even if the start-up check were passed by, production would still ask.
    const real = createApp({ ...deps, env: { ...deps.env, KIOSK_ENV: 'production', ADMIN_SKIP_CODE: true } });
    await admin.attempt(real, { code: undefined }).expect(401);
  });

  it('accepts each authenticator code once', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'finance');
    const code = admin.code();
    const both = await Promise.all([admin.attempt(app, { code }), admin.attempt(app, { code })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('locks for 15 minutes after five failures, even with the right details', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'support');
    await Promise.all(Array.from({ length: 7 }, () => admin.attempt(app, { password: 'wrong' })));
    const { lockedUntil } = (await AdminUser.findOne())!;
    expect(lockedUntil!.getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
    await admin.attempt(app).expect(401);
    await AdminUser.updateOne({}, { $set: { lockedUntil: new Date(Date.now() - 1) } });
    await admin.attempt(app).expect(200);
  });

  it('ends at sign-out, at eight hours, and when the person is deactivated', async () => {
    const { deps, app } = setup();
    const admin = await createAdmin(deps, 'operations');
    const session = await admin.signIn(app);
    await session.get('/v1/admin/me').expect(200);
    const { expiresAt } = (await AdminSession.findOne())!;
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(8 * 3_600_000);
    await AdminUser.updateOne({}, { $set: { active: false, status: 'suspended' } });
    await session.get('/v1/admin/me').expect(401);
    await AdminUser.updateOne({}, { $set: { active: true, status: 'active' } });
    await session.post('/v1/admin/auth/sign-out').expect(200);
    await session.get('/v1/admin/me').expect(401);
  });

  it('refuses a customer’s token, and calls that skip the console’s server', async () => {
    const { deps, app } = setup();
    const customer = await signIn(app, '0712000001');
    await customer
      .call('get', '/v1/admin/me')
      .set('X-Service-Token', deps.env.ADMIN_SERVICE_TOKEN)
      .expect(401);
    const admin = await createAdmin(deps, 'super_admin');
    const { headers } = await admin.signIn(app);
    await request(app).get('/v1/admin/me').set('Authorization', headers.Authorization).expect(401);
  });
});

describe('approvals', () => {
  it('open only to the roles in the access table; refusals are audited', async () => {
    const { deps, app } = setup();
    const allowed = {
      business: ['super_admin', 'verification'],
      rider: ['super_admin', 'operations', 'rider_ops', 'read_only'],
    };
    for (const role of ADMIN_ROLES) {
      const session = await (await createAdmin(deps, role)).signIn(app);
      for (const [kind, roles] of Object.entries(allowed)) {
        const res = await session.get(`/v1/admin/applications?role=${kind}`);
        expect(res.status, `${role} ${kind}`).toBe(roles.includes(role) ? 200 : 403);
      }
    }
    expect(await AuditLog.count({ outcome: 'denied' })).toBe(ADMIN_ROLES.length * 2 - 6);
  });
});
