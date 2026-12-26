import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildApi, createApp } from '../src/app';
import { Business } from '../src/models/marketplace';
import { seed } from '../src/seed';
import { createAdmin, createOrder, signIn, testDeps, type Client, type TestDeps } from './helpers';

/** Every route the API has, from the same definitions it serves. A new route is covered as soon as it exists. */
const document = buildApi(testDeps()).openapi() as unknown as {
  paths: Record<string, Record<string, { security: object[]; tags: string[] }>>;
};
const ID = 'f'.repeat(24);
const routes = Object.entries(document.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, { security }]) => ({
    method: method as 'get' | 'post' | 'put' | 'patch' | 'delete',
    path,
    url: path.replace(/\{\w+\}/g, ID),
    open: security.length === 0,
  })),
);

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  deps = testDeps();
  app = createApp(deps);
});

describe('every route', () => {
  it('is public only if it is on this list', () => {
    expect(
      routes
        .filter((r) => r.open)
        .map((r) => `${r.method} ${r.path}`)
        .sort(),
    ).toMatchInlineSnapshot(`
      [
        "get /health",
        "get /health/ready",
        "get /v1/catalog/ads",
        "get /v1/catalog/businesses",
        "get /v1/catalog/businesses/{id}",
        "get /v1/catalog/businesses/{id}/products",
        "get /v1/catalog/businesses/{id}/reviews",
        "get /v1/catalog/categories",
        "get /v1/catalog/products",
        "get /v1/market",
        "post /v1/app-starts",
        "post /v1/auth/otp",
        "post /v1/auth/refresh",
        "post /v1/auth/verify",
        "post /v1/catalog/ads/{id}/click",
        "post /v1/crashes",
        "post /v1/payments/hooks/{provider}/{country}/{secret}",
        "post /v1/payments/mpesa/callback/{secret}",
        "post /v1/payments/mpesa/result/{secret}",
        "post /v1/payments/mpesa/timeout/{secret}",
        "post /v1/recipient/order",
        "post /v1/recipient/report",
      ]
    `);
  });

  it('needs a session', async () => {
    const closed = routes.filter((r) => !r.open);
    expect(closed.length).toBeGreaterThan(100);
    for (const [i, r] of closed.entries()) {
      // There are more routes than one made-up session may ask in a minute, so a fresh server takes over.
      if (i % 200 === 199) app = createApp(deps);
      const bare = await request(app)[r.method](r.url).send({});
      expect(bare.status, `${r.method} ${r.path}`).toBe(401);
      const again = request(app)[r.method](r.url);
      const forged = await again.set('Authorization', `Bearer ${'a'.repeat(43)}`).send({});
      expect(forged.status, `${r.method} ${r.path}`).toBe(401);
    }
  });

  it('keeps a customer out of shop, rider and staff routes', async () => {
    const amina = await signIn(app, '0712345678');
    for (const r of routes.filter((x) => /^\/v1\/(business|rider|admin)\//.test(x.path) && !x.open)) {
      const res = await amina.call(r.method, r.url, {});
      expect(res.status, `${r.method} ${r.path}`).toBe(r.path.startsWith('/v1/admin') ? 401 : 403);
    }
  });

  it('never opens staff routes to a staff token without the console’s own', async () => {
    const boss = await (await createAdmin(deps, 'super_admin')).signIn(app);
    const { Authorization } = boss.headers;
    for (const r of routes.filter((x) => x.path.startsWith('/v1/admin') && !x.open)) {
      const res = await request(app)[r.method](r.url).set({ Authorization }).send({});
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
  });
});

describe('someone else’s records', () => {
  let amina: Client;
  let other: Client;
  beforeEach(async () => {
    await seed(deps.vault);
    amina = await signIn(app, '0712345678');
    other = await signIn(app, '0700000001', 'Omar Said');
  });

  it('answer like records that don’t exist', async () => {
    const mine = await createOrder(String((await Business.findOne())!.id), amina.me.id);
    const calls = routes.filter((r) => /^\/v1\/(customer\/orders|payments)\/\{/.test(r.path) && !r.open);
    expect(calls.length).toBeGreaterThan(4);
    for (const r of calls) {
      const res = await other.call(r.method, r.path.replace(/\{\w+\}/g, mine.id), {
        reason: 'x',
        outcome: 'paid',
        stars: 5,
        amount: 10,
      });
      expect([400, 404], `${r.method} ${r.path}: ${res.status}`).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toContain(mine.number);
    }
  });
});

describe('hostile input', () => {
  it('can’t reach the database as an operator', async () => {
    await seed(deps.vault);
    for (const phone of [{ $gt: '' }, ['0712345678'], { $ne: null }])
      await request(app).post('/v1/auth/otp').send({ phone }).expect(400);
    await request(app)
      .post('/v1/auth/verify')
      .send({ phone: '0712345678', code: { $ne: null } })
      .expect(400);
    const admin = await createAdmin(deps, 'finance').catch(() => null);
    if (admin) await admin.attempt(app, { password: { $ne: null } }).expect(400);
    for (const query of ['q[$ne]=x', 'q=(', 'q=.*', 'q=%24where', 'category[$gt]='])
      expect((await request(app).get(`/v1/catalog/businesses?${query}`)).status, query).toBeLessThan(500);
  });

  it('can’t change an object’s prototype or add fields', async () => {
    const amina = await signIn(app, '0712345678');
    const res = await request(app)
      .patch('/v1/me')
      .set('Authorization', `Bearer ${amina.token}`)
      .type('json')
      .send('{"name":"Amina","__proto__":{"roles":["business"]},"roles":["business"],"activeRole":"rider"}');
    expect(res.status).toBeLessThan(500);
    const me = await amina.call('get', '/v1/me').expect(200);
    expect(me.body.activeRole).toBe('customer');
    expect(({} as { roles?: unknown }).roles).toBeUndefined();
  });

  it('gets safe headers and no hint of what runs here', async () => {
    const { headers } = await request(app).get('/health');
    expect(headers['x-powered-by']).toBeUndefined();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toContain('max-age');
    expect(headers['content-security-policy']).toBeDefined();
  });
});
