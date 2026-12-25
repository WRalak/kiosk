import { createServer, type AddressInfo } from 'node:net';
import { ADMIN_POWER_KEYS, ADMIN_ROLES, ADMIN_SECTIONS } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildApi, createApp } from '../src/app';
import { rows } from '../src/database/model';
import {
  AdminInvitation,
  AdminReset,
  AdminRoleRow,
  AdminSession,
  AdminSignIn,
  AdminUser,
  Approval,
  AuditLog,
} from '../src/models/admin';
import { matchTotp, totpAt, totpStep } from '../src/services/crypto';
import { createMail } from '../src/services/mail';
import { accessOf } from '../src/services/permissions';
import { problemsNow } from '../src/services/now';
import { createAdmin, oneIsEnough, settled, testDeps, type TestDeps } from './helpers';

const reason = 'Agreed with the owner';
const PASSWORD = 'a long enough password';
let deps: TestDeps;
let app: ReturnType<typeof createApp>;
type Staff = Awaited<ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>;
const staff = async (role: string, who?: string) => (await createAdmin(deps, role, who)).signIn(app);
const idOf = async (who: string) => (await AdminUser.findOne({ email: `${who}@kiosk.co.ke` }).orFail()).id;
/** What the console's own server sends for people who aren't signed in. */
const open = (path: string, body: object = {}) =>
  request(app)
    .post(`/v1/admin/auth/${path}`)
    .set({ 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN })
    .send(body);
const codeFor = (key: string, offset = 0) => totpAt(key, totpStep() + offset);
const invite = (by: Staff, email: string, role = 'support', extra: object = {}) =>
  by.post('/v1/admin/invitations', { name: 'Joyce Kerubo', email, role, ...extra });
/** From the invitation to being signed in, as the person invited. */
const accept = async (token: string, email: string) => {
  const { body } = await open('join', { token, password: PASSWORD }).expect(200);
  const res = await open('sign-in', { email, password: PASSWORD, code: codeFor(body.key) }).expect(200);
  return res.body as { token: string; user: { role: string; sections: string[] } };
};
const as = (token: string) => ({
  'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN,
  Authorization: `Bearer ${token}`,
});

beforeEach(() => {
  deps = testDeps();
  app = createApp(deps);
});

describe('bringing someone in', () => {
  it('lets a super admin create an account, which signs in with its first password and a new authenticator', async () => {
    const boss = await staff('super_admin');
    const { body } = await boss
      .post('/v1/admin/staff', {
        name: 'Joyce Kerubo',
        email: 'Joyce@kiosk.co.ke',
        phone: '0712 000 111',
        role: 'finance',
      })
      .expect(201);
    const key = (await open('set-up', body).expect(200)).body.key;
    await open('sign-in', { ...body, code: codeFor(key) }).expect(200);
    const { body: list } = await boss.get('/v1/admin/staff?q=joyce').expect(200);
    expect(list.rows).toMatchObject([
      {
        email: 'joyce@kiosk.co.ke',
        phone: '254712000111',
        roleName: 'Finance Admin',
        status: 'active',
        invitedBy: 'super_admin',
        authenticator: true,
        signedIn: true,
      },
    ]);
    expect(await AuditLog.count({ action: 'Created an administrator', target: 'joyce@kiosk.co.ke' })).toBe(1);
  });

  it('lets a super admin invite someone, who chooses a password and scans a key, once', async () => {
    const boss = await staff('super_admin');
    const { body } = await invite(boss, 'joyce@kiosk.co.ke', 'finance').expect(201);
    expect(body).toMatchObject({ emailed: false, link: { page: 'join' } });
    const { token } = body.link;
    // The link itself is nowhere in the database.
    expect(JSON.stringify(await AdminInvitation.find().select('+tokenHash'))).not.toContain(token);
    expect((await open('invitation', { token }).expect(200)).body).toMatchObject({
      email: 'joyce@kiosk.co.ke',
      roleName: 'Finance Admin',
    });
    // What the browser adds about itself is refused, not believed.
    await open('join', { token, password: PASSWORD, role: 'super_admin' }).expect(400);
    await open('join', { token, password: 'short' }).expect(400);
    const joined = await accept(token, 'joyce@kiosk.co.ke');
    expect(joined.user.role).toBe('finance');
    await open('join', { token, password: PASSWORD }).expect(410);
    await open('invitation', { token }).expect(410);
    const { body: list } = await boss.get('/v1/admin/invitations?view=accepted').expect(200);
    expect(list.rows).toMatchObject([{ status: 'accepted', person: await idOf('joyce') }]);
  });

  it('ends an invitation after 72 hours, when it is cancelled, and when a new link is made', async () => {
    const boss = await staff('super_admin');
    const first = (await invite(boss, 'joyce@kiosk.co.ke').expect(201)).body;
    const hours = (Date.parse(first.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(71.9);
    expect(hours).toBeLessThanOrEqual(72);
    await invite(boss, 'joyce@kiosk.co.ke').expect(409);
    const { id } = await AdminInvitation.findOne().orFail();
    const second = (await boss.post(`/v1/admin/invitations/${id}/resend`).expect(200)).body;
    await open('join', { token: first.link.token, password: PASSWORD }).expect(410);
    await open('invitation', { token: second.link.token }).expect(200);

    await AdminInvitation.updateOne({ id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await open('invitation', { token: second.link.token }).expect(410);
    await open('join', { token: second.link.token, password: PASSWORD }).expect(410);
    expect((await boss.get('/v1/admin/invitations?view=expired').expect(200)).body.total).toBe(1);

    const third = (await boss.post(`/v1/admin/invitations/${id}/resend`).expect(200)).body;
    await boss.post(`/v1/admin/invitations/${id}/revoke`, { reason }).expect(200);
    await open('join', { token: third.link.token, password: PASSWORD }).expect(410);
    await boss.post(`/v1/admin/invitations/${id}/resend`).expect(409);
    expect(await AdminUser.exists({ email: 'joyce@kiosk.co.ke' })).toBe(false);
  });

  it('asks another super admin before there is a third, but lets the only one bring in the second', async () => {
    const boss = await staff('super_admin');
    const second = (await invite(boss, 'second@kiosk.co.ke', 'super_admin').expect(201)).body;
    await accept(second.link.token, 'second@kiosk.co.ke');
    // The first saw the second's link, so the two of them count as one person.
    expect(await AdminUser.findById(await idOf('second'))).toMatchObject({
      madeBy: await idOf('super_admin'),
    });
    const { body } = await invite(boss, 'third@kiosk.co.ke', 'super_admin').expect(201);
    expect(body.waiting).toBeTruthy();
    expect(await AdminInvitation.exists({ email: 'third@kiosk.co.ke' })).toBe(false);
    await boss
      .post('/v1/admin/staff', { name: 'Third', email: 'third@kiosk.co.ke', role: 'super_admin' })
      .expect(409);
    await boss.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(403);
    const other = await staff('super_admin', 'other');
    const done = await other
      .post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason })
      .expect(200);
    expect(JSON.stringify(done.body)).not.toContain('token');
    expect(await AdminInvitation.exists({ email: 'third@kiosk.co.ke', status: 'pending' })).toBe(true);
  });
});

describe('who may do what', () => {
  it('gives each role only its own permissions, on every endpoint', async () => {
    const operations = await staff('operations');
    await operations.get('/v1/admin/orders').expect(200);
    for (const path of [
      '/finance',
      '/ledger',
      '/payouts',
      '/transactions',
      '/boards/finance',
      '/reports/ledger',
    ])
      await operations.get(`/v1/admin${path}`).expect(403);
    await operations.post('/v1/admin/payouts/prepare', { payeeType: 'business' }).expect(403);
    const marketing = await staff('marketing');
    await marketing.get('/v1/admin/promotions').expect(200);
    await marketing.get('/v1/admin/customers').expect(403);
    const finance = await staff('finance');
    await finance.get('/v1/admin/payouts').expect(200);
    for (const [path, one] of [
      ['/team', operations],
      ['/staff', finance],
      ['/invitations', marketing],
      ['/sessions', finance],
      ['/sign-ins', finance],
      ['/permissions', finance],
      ['/audit', finance],
    ] as const)
      await one.get(`/v1/admin${path}`).expect(403);
    expect(await AuditLog.count({ outcome: 'denied' })).toBeGreaterThanOrEqual(14);
  });

  it('keeps finance away from super admin accounts, even with the powers to look after staff', async () => {
    const boss = await staff('super_admin');
    const finance = await staff('finance');
    const bossId = await idOf('super_admin');
    const tries = (by: Staff) => [
      by.post(`/v1/admin/staff/${bossId}/status`, { status: 'suspended', reason }),
      by.post(`/v1/admin/staff/${bossId}/role`, { role: 'support', reason }),
      by.post(`/v1/admin/staff/${bossId}/reset`, { reason }),
      by.post(`/v1/admin/staff/${bossId}/delete`, { reason }),
      by.post(`/v1/admin/staff/${bossId}/sign-out`, { reason }),
      by.patch(`/v1/admin/staff/${bossId}`, { name: 'Mine', email: 'x@kiosk.co.ke', phone: null, reason }),
      invite(by, 'mine@kiosk.co.ke', 'super_admin'),
    ];
    for (const res of await Promise.all(tries(finance))) expect(res.status).toBe(403);

    await oneIsEnough();
    const { body } = await boss.get('/v1/admin/permissions').expect(200);
    const now = body.roles.find((r: { role: string }) => r.role === 'finance');
    await boss
      .put('/v1/admin/permissions/finance', {
        sections: [...now.sections, 'admins'],
        manage: now.manage,
        powers: [...now.powers, 'admins_create', 'admins_update', 'admins_suspend', 'admins_delete'],
        reason,
      })
      .expect(200);
    for (const res of await Promise.all(tries(finance))) expect(res.status).toBe(403);
    const session = await AdminSession.findOne({ adminUserId: bossId }).orFail();
    await finance.post(`/v1/admin/sessions/${session.id}/end`, { reason }).expect(403);
    expect(await AdminUser.findById(bossId)).toMatchObject({ role: 'super_admin', status: 'active' });
    await boss.get('/v1/admin/me').expect(200);
    // Nor someone with permissions finance lacks. Someone with fewer is theirs to look after.
    await staff('operations');
    await finance
      .post(`/v1/admin/staff/${await idOf('operations')}/status`, { status: 'suspended', reason })
      .expect(403);
    await invite(finance, 'new@kiosk.co.ke', 'operations').expect(403);
    await invite(finance, 'new@kiosk.co.ke', 'finance').expect(201);
  });

  it('lets nobody raise themselves', async () => {
    await oneIsEnough();
    const boss = await staff('super_admin');
    const made = await boss
      .post('/v1/admin/roles', {
        name: 'Team lead',
        sections: ['overview', 'admins', 'orders'],
        manage: [],
        powers: ['admins_create', 'admins_update', 'admins_suspend'],
        reason,
      })
      .expect(201);
    const lead = await staff(made.body.role, 'lead');
    const me = await idOf('lead');
    await lead.post(`/v1/admin/staff/${me}/role`, { role: 'finance', reason }).expect(409);
    await lead.post(`/v1/admin/staff/${me}/role`, { role: 'super_admin', reason }).expect(409);
    await lead
      .put(`/v1/admin/permissions/${made.body.role}`, { sections: ['finance'], powers: [], reason })
      .expect(403);
    await lead
      .post('/v1/admin/roles', { name: 'Mine', sections: ['finance'], powers: [], reason })
      .expect(403);
    await lead.put(`/v1/admin/staff/${me}/countries`, { countries: ['UG'] }).expect(403);
    await lead.patch('/v1/admin/me/details', { name: 'Lead', phone: null, role: 'super_admin' }).expect(400);
    // The form offers them only what they could give.
    const { body } = await lead.get('/v1/admin/team/roles').expect(200);
    expect(body.roles.filter((r: { may: boolean }) => r.may)).toMatchObject([{ role: made.body.role }]);
    // Nor through someone else: they can't hand out what they lack, or take over an account that has more.
    await invite(lead, 'friend@kiosk.co.ke', 'finance').expect(403);
    await staff('support');
    await lead.post(`/v1/admin/staff/${await idOf('support')}/role`, { role: 'finance', reason }).expect(403);
    await lead.post(`/v1/admin/staff/${await idOf('support')}/reset`, { reason }).expect(403);
    // Not even a super admin can give away the power over permissions.
    await boss
      .post('/v1/admin/roles', { name: 'Shadow', sections: ['roles'], powers: ['staff'], reason })
      .expect(409);
    expect(await AdminUser.findById(me)).toMatchObject({ role: made.body.role });
    expect(await accessOf(made.body.role)).toMatchObject({ manage: [] });
  });

  it('refuses every change to a read-only admin, and to a role that may only look', async () => {
    await oneIsEnough();
    const boss = await staff('super_admin');
    // The most it can ever be given.
    await boss
      .put('/v1/admin/permissions/read_only', { sections: ADMIN_SECTIONS, powers: [], reason })
      .expect(200);
    await boss
      .put('/v1/admin/permissions/read_only', {
        sections: ['orders'],
        manage: ['orders'],
        powers: [],
        reason,
      })
      .expect(409);
    await boss
      .put('/v1/admin/permissions/read_only', { sections: ['orders'], powers: ['refunds'], reason })
      .expect(409);
    const viewer = await staff('read_only');
    await viewer.get('/v1/admin/orders').expect(200);
    // Every way in that isn't reading, straight from the list of routes, so a new one can't be forgotten.
    const own = /\/auth\/|\/me\/|live-ticket|\/requests\/|settings\/\{key\}\/preview/;
    const changes = Object.entries(buildApi(deps).openapi().paths ?? {}).flatMap(([path, methods]) =>
      path.startsWith('/v1/admin/') && !own.test(path)
        ? Object.keys(methods as object)
            .filter((m) => m !== 'get')
            .map((m) => [m as 'post' | 'put' | 'patch', path] as const)
        : [],
    );
    expect(changes.length).toBeGreaterThan(60);
    const before = await AuditLog.count({ actor: 'read_only@kiosk.co.ke', outcome: 'ok' });
    const let_in: string[] = [];
    for (const [method, path] of changes) {
      const to = path.replace(/\{(\w+)\}/g, (_, key: string) =>
        key === 'kind'
          ? 'business'
          : key === 'role'
            ? 'support'
            : key === 'key'
              ? 'delivery'
              : 'a'.repeat(24),
      );
      const res = await viewer[method](to, {});
      // 400 means the body was looked at first. Those are tried with a proper one below.
      if (![400, 403].includes(res.status)) let_in.push(`${method} ${to} ${res.status}`);
    }
    expect(let_in).toEqual([]);
    expect(await AuditLog.count({ actor: 'read_only@kiosk.co.ke', outcome: 'ok' })).toBe(before);
    const bossId = await idOf('super_admin');
    for (const [method, path, body] of [
      ['put', '/v1/admin/settings/serviceFee', { value: {}, note: reason }],
      ['post', `/v1/admin/staff/${bossId}/status`, { status: 'suspended', reason }],
      ['post', '/v1/admin/reveal', { kind: 'customer', id: bossId, reason }],
      ['post', '/v1/admin/categories', {}],
    ] as const)
      expect([403, 404]).toContain((await viewer[method](path, body)).status);

    const looks = await boss
      .post('/v1/admin/roles', { name: 'Zone viewer', sections: ['zones'], manage: [], powers: [], reason })
      .expect(201);
    const one = await staff(looks.body.role, 'zones');
    await one.get('/v1/admin/zones').expect(200);
    const zone = (await one.get('/v1/admin/zones')).body.zones[0];
    const pause = { active: false, reason };
    expect((await one.post(`/v1/admin/zones/${zone.id}`, pause)).status).toBe(403);
    expect(
      await AuditLog.count({
        actor: 'zones@kiosk.co.ke',
        action: 'Tried to change zones',
        outcome: 'denied',
      }),
    ).toBe(1);
  });

  it('keeps strangers out of every admin endpoint', async () => {
    const paths = Object.entries(buildApi(deps).openapi().paths ?? {}).filter(([p]) =>
      p.startsWith('/v1/admin/'),
    );
    const answers = await Promise.all(
      paths.flatMap(([path, methods]) =>
        Object.keys(methods as object).flatMap((m) => {
          const to = path.replace(/\{\w+\}/g, 'a'.repeat(24));
          const method = m as 'get' | 'post' | 'put' | 'patch';
          const one = () => request(app)[method](to);
          return [
            one().send({}),
            // The console's own server, but with nobody signed in.
            ...(path.includes('/auth/')
              ? []
              : [
                  one()
                    .set(as('x'.repeat(43)))
                    .send({}),
                ]),
          ].map(async (r) => `${m} ${path} ${(await r).status}`);
        }),
      ),
    );
    expect(answers.length).toBeGreaterThan(200);
    expect(answers.filter((a) => !a.endsWith(' 401'))).toEqual([]);
  });
});

describe('roles', () => {
  it('come with KIOSK’s own nine, which can’t be removed, and others can be made, renamed and retired', async () => {
    const boss = await staff('super_admin');
    const list = async () => (await boss.get('/v1/admin/permissions').expect(200)).body.roles;
    expect((await list()).map((r: { role: string }) => r.role)).toEqual([...ADMIN_ROLES]);
    const night = {
      name: 'Night dispatcher',
      sections: ['orders', 'riders'],
      manage: ['orders'],
      powers: ['dispatch'],
      reason,
    };
    const { role } = (await boss.post('/v1/admin/roles', night).expect(201)).body;
    await boss.post('/v1/admin/roles', { ...night, name: 'night DISPATCHER' }).expect(409);
    // Changing a part it can't open makes no sense.
    await boss.post('/v1/admin/roles', { ...night, name: 'Odd', manage: ['zones'] }).expect(409);
    const person = await staff(role, 'night');
    expect((await person.get('/v1/admin/me').expect(200)).body).toMatchObject({
      role,
      roleName: 'Night dispatcher',
      sections: ['orders', 'riders'],
      manage: ['orders'],
      powers: ['dispatch'],
    });
    await person.get('/v1/admin/riders').expect(200);
    await person.get('/v1/admin/customers').expect(403);
    await boss.patch(`/v1/admin/roles/${role}`, { name: 'Night desk' }).expect(200);
    await boss.post(`/v1/admin/roles/${role}/retire`, { reason }).expect(409);
    await oneIsEnough();
    await boss.post(`/v1/admin/staff/${await idOf('night')}/role`, { role: 'support', reason }).expect(200);
    await boss.post(`/v1/admin/roles/${role}/retire`, { reason }).expect(200);
    await boss.post(`/v1/admin/staff/${await idOf('night')}/role`, { role, reason }).expect(400);
    await boss.post('/v1/admin/roles/support/retire', { reason }).expect(409);
    expect((await list()).some((r: { role: string }) => r.role === role)).toBe(false);
  });

  it('keep what they could do before looking and changing were apart', async () => {
    const boss = await staff('super_admin');
    await rows(sql`insert into role_access (id, role, sections, powers, by, reason, at)
      values ('aaaaaaaaaaaaaaaaaaaaaaaa', 'support', '{orders,zones}', '{dispatch}', 'before', 'before', now())`);
    expect(await accessOf('support')).toEqual({
      sections: ['orders', 'zones'],
      manage: ['orders', 'zones'],
      powers: ['dispatch'],
      without: [],
    });
    expect((await boss.get('/v1/admin/me')).body.powers).toHaveLength(ADMIN_POWER_KEYS.length);
  });
});

describe('stopping someone', () => {
  it('suspends at once, and lets them back only when a second person agrees', async () => {
    const boss = await staff('super_admin');
    const login = await createAdmin(deps, 'support');
    const support = await login.signIn(app);
    const id = login.user.id;
    await boss.post(`/v1/admin/staff/${id}/status`, { status: 'suspended', reason }).expect(200);
    for (const path of ['/me', '/orders', '/support']) await support.get(`/v1/admin${path}`).expect(401);
    await login.attempt(app, { code: login.code(1) }).expect(401);
    expect(await AdminSignIn.findOne({ adminUserId: id, ok: false })).toMatchObject({
      reason: 'account suspended',
    });
    const { body } = await boss
      .post(`/v1/admin/staff/${id}/status`, { status: 'active', reason })
      .expect(200);
    await boss.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(403);
    await login.attempt(app, { code: login.code(1) }).expect(401);
    const other = await staff('super_admin', 'other');
    await other.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(200);
    await login.attempt(app, { code: login.code(1) }).expect(200);
    await boss.post(`/v1/admin/staff/${id}/status`, { status: 'deactivated', reason }).expect(200);
    expect(await AdminUser.findById(id)).toMatchObject({
      active: false,
      status: 'deactivated',
      statusNote: reason,
    });
  });

  it('deletes only with a second person, keeps the history, and lets them be invited again', async () => {
    const boss = await staff('super_admin');
    const support = await staff('support');
    const id = await idOf('support');
    const { body } = await boss.post(`/v1/admin/staff/${id}/delete`, { reason }).expect(200);
    await support.get('/v1/admin/me').expect(200);
    await boss.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(403);
    const other = await staff('super_admin', 'other');
    await other.post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: reason }).expect(200);
    await support.get('/v1/admin/me').expect(401);
    const names = async (q: string) =>
      (await boss.get(`/v1/admin/staff${q}`).expect(200)).body.rows.map((r: { email: string }) => r.email);
    expect(await names('')).not.toContain('support@kiosk.co.ke');
    expect(await names('?status=deleted')).toEqual(['support@kiosk.co.ke']);
    expect(await AuditLog.count({ actor: 'support@kiosk.co.ke' })).toBeGreaterThan(0);
    await boss.post(`/v1/admin/staff/${id}/status`, { status: 'active', reason }).expect(404);
    const again = (await invite(boss, 'support@kiosk.co.ke', 'finance').expect(201)).body;
    await accept(again.link.token, 'support@kiosk.co.ke');
    expect(await idOf('support')).toBe(id);
  });

  it('never leaves KIOSK without a super admin, even when two close each other at once', async () => {
    await oneIsEnough();
    const [a, b] = [await staff('super_admin', 'a'), await staff('super_admin', 'b')];
    const stop = async (by: Staff, who: string) =>
      by.post(`/v1/admin/staff/${await idOf(who)}/status`, { status: 'suspended', reason });
    await stop(a, 'a').then((r) => expect(r.status).toBe(409));
    await Promise.all([stop(a, 'b'), stop(b, 'a')]);
    expect(await AdminUser.count({ role: 'super_admin', active: true })).toBe(1);
  });
});

describe('sessions', () => {
  it('stop working when they are ended, one at a time or all together', async () => {
    const boss = await staff('super_admin');
    const login = await createAdmin(deps, 'support');
    const one = await login.signIn(app);
    const two = as((await login.attempt(app, { code: login.code(1) }).expect(200)).body.token);
    const { body } = await boss.get('/v1/admin/sessions?q=support').expect(200);
    expect(body.total).toBe(2);
    const oldest = body.rows.sort((x: { since: string }, y: { since: string }) =>
      x.since.localeCompare(y.since),
    )[0];
    await boss.post(`/v1/admin/sessions/${oldest.id}/end`, { reason }).expect(200);
    await one.get('/v1/admin/me').expect(401);
    await open('refresh').set(one.headers).expect(401);
    await request(app).get('/v1/admin/me').set(two).expect(200);
    await boss.post(`/v1/admin/staff/${login.user.id}/sign-out`, { reason }).expect(200);
    await request(app).get('/v1/admin/me').set(two).expect(401);
    const mine = (await boss.get('/v1/admin/sessions').expect(200)).body.rows[0];
    expect(mine.current).toBe(true);
    await boss.post(`/v1/admin/sessions/${mine.id}/end`, { reason }).expect(409);
  });

  it('change their key as they go, and end when an old key turns up later', async () => {
    const support = await staff('support');
    const change = (headers: Record<string, string>) => open('refresh').set(headers);
    expect((await change(support.headers).expect(200)).body.token).toBeNull();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const { id, expiresAt } = await AdminSession.findOne().orFail();
    await AdminSession.updateOne({ id }, { $set: { changedAt: ago(11) } });
    const { token } = (await change(support.headers).expect(200)).body;
    const next = as(token);
    await request(app).get('/v1/admin/me').set(next).expect(200);
    // For a request that was already on its way.
    await support.get('/v1/admin/me').expect(200);
    expect(await AdminSession.findById(id)).toMatchObject({ expiresAt });
    await AdminSession.updateOne({ id }, { $set: { previousUntil: ago(1) } });
    await support.get('/v1/admin/me').expect(401);
    await request(app).get('/v1/admin/me').set(next).expect(401);
    expect(await AuditLog.count({ action: /had been replaced was used again/ })).toBe(1);
  });
});

describe('getting back in', () => {
  it('stops the old password at once when a new one is required, and the link works once', async () => {
    const boss = await staff('super_admin');
    const login = await createAdmin(deps, 'support');
    const support = await login.signIn(app);
    const { body } = await boss.post(`/v1/admin/staff/${login.user.id}/reset`, { reason }).expect(200);
    await support.get('/v1/admin/me').expect(401);
    await login.attempt(app, { code: login.code(1) }).expect(401);
    const { token } = body.link;
    expect((await open('reset-link', { token }).expect(200)).body).toMatchObject({
      code: true,
      authenticator: false,
    });
    // Having the link isn't enough: it takes their authenticator too.
    await open('reset', { token, password: PASSWORD }).expect(400);
    await open('reset', { token, password: PASSWORD, code: '000000' }).expect(400);
    await open('reset', { token, password: PASSWORD, code: login.code(1) }).expect(200);
    await open('reset', { token, password: PASSWORD, code: login.code(1) }).expect(410);
    expect(await AdminUser.findById(login.user.id)).toMatchObject({ madeBy: await idOf('super_admin') });
  });

  it('gives a new authenticator key only when a colleague asked for that', async () => {
    const boss = await staff('super_admin');
    const login = await createAdmin(deps, 'support');
    await login.signIn(app);
    const { body } = await boss
      .post(`/v1/admin/staff/${login.user.id}/reset`, { authenticator: true, reason })
      .expect(200);
    const { key } = (await open('reset', { token: body.link.token, password: PASSWORD }).expect(200)).body;
    await login.attempt(app, { password: PASSWORD, code: login.code(1) }).expect(401);
    await login.attempt(app, { password: PASSWORD, code: codeFor(key) }).expect(200);
    const { totpSecret } = await AdminUser.findById(login.user.id).select('+totpSecret').orFail();
    expect(matchTotp(deps.vault.decrypt(totpSecret), codeFor(key, 1), 0)).not.toBeNull();
  });

  it('emails a forgotten password link to staff, and says the same to everyone else', async () => {
    const sent: string[] = [];
    deps.mail = { send: async (to, _subject, text) => void sent.push(`${to}\n${text}`) };
    deps.env.ADMIN_URL = 'https://admin.example.com';
    app = createApp(deps);
    const login = await createAdmin(deps, 'support');
    await login.signIn(app);
    const known = await open('forgot', { email: login.user.email }).expect(200);
    const stranger = await open('forgot', { email: 'nobody@kiosk.co.ke' }).expect(200);
    expect(stranger.body).toEqual(known.body);
    await settled();
    expect(sent).toHaveLength(1);
    const token = /admin\.example\.com\/reset#([\w-]+)/.exec(sent[0]!)![1]!;
    await AdminReset.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    await open('reset', { token, password: PASSWORD, code: login.code(1) }).expect(410);
    await AdminReset.updateMany({}, { $set: { expiresAt: new Date(Date.now() + 60_000) } });
    await open('reset', { token, password: PASSWORD, code: login.code(1) }).expect(200);
    await login.attempt(app).expect(401);
  });

  it('sends real email over SMTP, and shows the link instead when that fails', async () => {
    let mail = '';
    const server = createServer((socket) => {
      let body = false;
      socket.write('220 test\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString();
        if (body) {
          mail += text;
          if (text.endsWith('\r\n.\r\n')) {
            body = false;
            socket.write('250 kept\r\n');
          }
          return;
        }
        if (/^DATA/i.test(text)) {
          body = true;
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(text)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    Object.assign(deps.env, {
      SMTP_URL: `smtp://127.0.0.1:${port}`,
      MAIL_FROM: 'KIOSK <staff@example.com>',
      ADMIN_URL: 'https://admin.example.com',
    });
    deps.mail = createMail(deps.env);
    app = createApp(deps);
    const boss = await staff('super_admin');
    const { body } = await invite(boss, 'joyce@kiosk.co.ke').expect(201);
    expect(body).toMatchObject({ emailed: true, link: null });
    const text = mail.replace(/=\r\n/g, '').replace(/=3D/g, '=');
    const token = /admin\.example\.com\/join#([\w-]{43})/.exec(text)![1]!;
    await accept(token, 'joyce@kiosk.co.ke');
    // Nobody else saw the link, so she is a second person in her own right.
    expect((await AdminUser.findById(await idOf('joyce')))!.madeBy).toBeFalsy();

    await new Promise((done) => server.close(done));
    const failed = await invite(boss, 'peter@kiosk.co.ke').expect(201);
    expect(failed.body).toMatchObject({
      emailed: false,
      link: { page: 'join' },
      problem: expect.any(String),
    });
    expect(await AdminInvitation.findOne({ email: 'peter@kiosk.co.ke' })).toMatchObject({
      shownTo: await idOf('super_admin'),
    });
  });
});

describe('what is written down', () => {
  it('has who, what, before, after, why, where and who agreed, for every change to the team', async () => {
    const boss = await staff('super_admin');
    const other = await staff('super_admin', 'other');
    await staff('support');
    const id = await idOf('support');
    const { body } = await boss
      .post(`/v1/admin/staff/${id}/role`, { role: 'finance', reason })
      .set({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36' })
      .expect(200);
    await other
      .post(`/v1/admin/requests/${body.waiting}`, { approve: true, note: 'Checked with HR' })
      .expect(200);
    const asked = await AuditLog.findOne({ action: /Asked for approval/ }).orFail();
    expect(asked).toMatchObject({
      actor: 'super_admin@kiosk.co.ke',
      reason,
      agent: expect.stringContaining('Chrome'),
    });
    const done = await AuditLog.findOne({ action: 'Set role to Finance Admin' }).orFail();
    expect(done).toMatchObject({
      actor: 'other@kiosk.co.ke',
      actorId: await idOf('other'),
      target: 'support@kiosk.co.ke',
      before: { role: 'support', status: 'active' },
      after: { role: 'finance', status: 'active' },
      reason,
      approvalId: body.waiting,
      outcome: 'ok',
    });
    expect(done.ip).toBeTruthy();
    expect(done.sessionId).toBeTruthy();
    const { body: log } = await boss.get(`/v1/admin/audit?kind=staff&id=${id}`).expect(200);
    expect(log.rows[0]).toMatchObject({ action: 'Set role to Finance Admin', approvalId: body.waiting });
    // A change that fails leaves nothing behind.
    const before = await AuditLog.count({ outcome: 'ok' });
    await boss
      .patch(`/v1/admin/staff/${id}`, { name: 'S', email: 'support@kiosk.co.ke', phone: null, reason })
      .expect(400);
    await boss
      .patch(`/v1/admin/staff/${id}`, { name: 'Support', email: 'other@kiosk.co.ke', phone: null, reason })
      .expect(409);
    expect(await AuditLog.count({ outcome: 'ok' })).toBe(before);
  });

  it('can’t be changed or deleted, by the API or in the database', async () => {
    const boss = await staff('super_admin');
    const { id } = await AuditLog.findOne().orFail();
    for (const method of ['post', 'put', 'patch', 'delete'] as const)
      for (const path of ['/v1/admin/audit', `/v1/admin/audit/${id}`, '/v1/admin/sign-ins'])
        await request(app)[method](path).set(boss.headers).send({ action: 'nothing' }).expect(404);
    const routes = Object.entries(buildApi(deps).openapi().paths ?? {}).filter(([p]) =>
      /audit|sign-ins/.test(p),
    );
    for (const [, methods] of routes) expect(Object.keys(methods as object)).toEqual(['get']);
    for (const table of ['audit_logs', 'admin_sign_ins'])
      for (const change of [`update ${table} set ip = 'x'`, `delete from ${table}`])
        await expect(rows(sql.raw(change))).rejects.toThrow('can only be added to');
    await expect(AuditLog.deleteMany({})).rejects.toThrow();
    await expect(AdminSignIn.updateMany({}, { $set: { ok: true } })).rejects.toThrow();
  });

  it('includes every sign-in, and points out one after many wrong tries', async () => {
    const boss = await staff('super_admin');
    const login = await createAdmin(deps, 'support');
    for (let i = 0; i < 3; i++) await login.attempt(app, { password: 'wrong' }).expect(401);
    await login.attempt(app).expect(200);
    await open('sign-in', { email: 'nobody@kiosk.co.ke', password: 'x', code: '123456' }).expect(401);
    const list = async (view: string) =>
      (await boss.get(`/v1/admin/sign-ins?view=${view}`).expect(200)).body.rows;
    expect(await list('failed')).toHaveLength(4);
    expect(await list('odd')).toMatchObject([
      { email: 'support@kiosk.co.ke', ok: true, odd: 'After 3 wrong tries' },
    ]);
    expect((await problemsNow()).filter((p) => p.section === 'admins')).toMatchObject([
      { title: 'Check a sign-in to the console', subject: { kind: 'staff', id: login.user.id } },
    ]);
    const { body } = await boss.get('/v1/admin/team').expect(200);
    expect(body).toMatchObject({
      total: 2,
      active: 2,
      signedIn: 2,
      failedToday: 4,
      suspended: 0,
      email: false,
    });
    const person = (await boss.get(`/v1/admin/staff/${login.user.id}`).expect(200)).body;
    expect(person.signIns).toHaveLength(4);
    expect(person.lastSignIn).toBeTruthy();
  });

  it('can be exported by those who may read it, and the export is recorded', async () => {
    const boss = await staff('super_admin');
    const finance = await staff('finance');
    for (const [report, first] of [
      ['administrators', 'Name'],
      ['admin_sign_ins', 'Time'],
      ['audit', 'Time'],
    ] as const) {
      await finance.get(`/v1/admin/reports/${report}`).expect(403);
      const { body } = await boss.get(`/v1/admin/reports/${report}`).expect(200);
      expect(Buffer.from(body.base64, 'base64').toString()).toMatch(new RegExp(`^\\W*${first}`));
    }
    expect(await AuditLog.count({ action: /^Downloaded the/ })).toBe(3);
  });
});

describe('two people', () => {
  it('never lets someone approve their own request, not even in the database', async () => {
    const boss = await staff('super_admin');
    const other = await staff('super_admin', 'other');
    await staff('support');
    const id = await idOf('support');
    for (const [path, body] of [
      ['role', { role: 'finance', reason }],
      ['delete', { reason }],
    ] as const) {
      const { waiting } = (await boss.post(`/v1/admin/staff/${id}/${path}`, body).expect(200)).body;
      await boss.post(`/v1/admin/requests/${waiting}`, { approve: true, note: reason }).expect(403);
      expect(await Approval.findById(waiting)).toMatchObject({ status: 'waiting' });
      const me = await idOf('super_admin');
      await expect(
        rows(sql`update approvals set status = 'approved', decided_by = ${me} where id = ${waiting}`),
      ).rejects.toThrow('two_people');
    }
    expect(await AdminUser.findById(id)).toMatchObject({ role: 'support', status: 'active' });
    // Whoever asks can't be the one it is about, either.
    const about = (await boss.post(`/v1/admin/staff/${await idOf('other')}/delete`, { reason }).expect(200))
      .body;
    await other.post(`/v1/admin/requests/${about.waiting}`, { approve: true, note: reason }).expect(409);
    expect(await AdminRoleRow.count({ builtIn: true })).toBe(ADMIN_ROLES.length);
  });
});
