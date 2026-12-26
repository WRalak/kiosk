import { randomUUID } from 'node:crypto';
import { FIRST_CATEGORIES } from '@kiosk/shared-types';
import type { BusinessLicences } from '@kiosk/validation';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { DocOf } from '../src/database/model';
import { AdminUser, Approval, AuditLog } from '../src/models/admin';
import { Address, StockMove, Zone } from '../src/models/commerce';
import { CommissionRule, ConfigVersion } from '../src/models/finance';
import { Business, CategoryRow, Order, Product, Rider, Staff } from '../src/models/marketplace';
import { Licence, RestrictedEvent } from '../src/models/restricted';
import { seed } from '../src/seed';
import { purgeDeletedAccounts } from '../src/services/purge';
import { runMoneyJobs } from '../src/services/schedule';
import {
  businessForm,
  createAdmin,
  joinStaff,
  oneIsEnough,
  openRole,
  settled,
  signIn,
  testDeps,
  type Client,
} from './helpers';

type Admin = Awaited<ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>;
type Shop = DocOf<typeof Business>;
let deps = testDeps();
let app = createApp(deps);
let amina: Client;
let addressId: string;
const reason = 'Agreed with the owner';
const staff = async (role: string, who?: string) => (await createAdmin(deps, role, who)).signIn(app);
const NOON = new Date('2026-12-22T09:00:00Z'); // Tuesday noon in Mombasa

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  await AdminUser.deleteMany({});
  addressId = (await Address.findOne().orFail()).id;
  amina = await signIn(app, '0712345678');
  return () => vi.useRealTimers();
});

const shopNamed = (name: RegExp) => Business.findOne({ name }).orFail();
const productNamed = (name: string) => Product.findOne({ name }).orFail();
const order = (shop: Shop, items: object[], extra: object = {}, who = amina) =>
  who.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items,
    fulfilment: 'delivery',
    addressId,
    paymentMethod: 'cash',
    ...extra,
  });
const codeOf = async (res: request.Test) => (await res).body.error?.code as string | undefined;
const list = async (query = '') =>
  (await request(app).get(`/v1/catalog/businesses?${query}`).expect(200)).body.businesses as {
    id: string;
    name: string;
    delivers: boolean | null;
    deliveryFee: number;
  }[];
const upload = async (who: Client, purpose: string, type = 'image/jpeg') => {
  const start = type === 'application/pdf' ? Buffer.from('%PDF-1.7') : Buffer.from([0xff, 0xd8, 0xff]);
  const data = Buffer.concat([start, Buffer.from('the rest of the file')]);
  const { body } = await who
    .call('post', '/v1/uploads', { purpose, contentType: type, size: data.length })
    .expect(201);
  const url = new URL(body.url);
  await request(app)
    .put(url.pathname + url.search)
    .set('Content-Type', type)
    .send(data)
    .expect(200);
  return body.key as string;
};

/** Made up for tests. Not a statement of any law. */
const RULES = {
  on: true,
  minimumAge: 21,
  licences: ['Test liquor licence'],
  places: [
    {
      region: 'Mombasa',
      except: ['Nyali'],
      hours: [{ days: [1, 2, 3, 4, 5, 6], from: '10:00', to: '20:00' }],
    },
  ],
  terms: 'Test terms: you are old enough, and you will show your ID to whoever brings it.',
  legal: {
    source: 'Test rules only',
    checkedBy: 'A. Tester',
    checkedOn: '2026-12-01',
    reviewBy: '2027-06-01',
  },
};
const setRules = (value: object = RULES) =>
  ConfigVersion.create({ key: 'restricted', value, effectiveFrom: new Date(), by: 'test' });
const terms = async (shop: Shop, items: object[]) =>
  (
    await amina
      .call('post', '/v1/customer/orders/quote', {
        businessId: shop.id,
        items,
        fulfilment: 'delivery',
        addressId,
      })
      .expect(200)
  ).body.restricted as { version: string; minimumAge: number; hours: string };

let corner: Shop;
let owner: Client;
let lager: { productId: string; qty: number };
/** The corner shop sells lager beside its sugar. Its owner is signed in. */
const cornerShop = async () => {
  corner = await shopNamed(/Mtwapa/);
  owner = await signIn(app, '0722000007');
  await owner.call('post', '/v1/me/role', { role: 'business' }).expect(200);
  lager = { productId: (await productNamed('Tusker Lager 500ml')).id, qty: 1 };
};
const licences = async (who = owner) =>
  (await who.call('get', '/v1/business/licences').expect(200)).body as BusinessLicences;
const sendLicence = async (who = owner, extra: object = {}) =>
  who.call('post', '/v1/business/licences', {
    kind: 'Test liquor licence',
    number: 'TL-0091',
    issuer: 'Test licensing board',
    expiresOn: '2027-03-31',
    file: await upload(who, 'document', 'application/pdf'),
    acceptTerms: (await licences(who)).version,
    ...extra,
  });
const approve = async (by: Admin, id: string, expiresOn = '2027-03-31') =>
  by.post(`/v1/admin/licences/${id}/decide`, {
    decision: 'approve',
    expiresOn,
    checkedWith: 'Called the test board, reference 12',
  });
const licensed = async () => {
  await setRules();
  await cornerShop();
  const { body } = await sendLicence();
  const checker = await staff('verification');
  await approve(checker, body.licences[0].id).then((r) => expect(r.status).toBe(200));
  return checker;
};
const events = async () => (await RestrictedEvent.find().sort({ at: 1, id: 1 })).map((e) => e.kind);

describe('categories', () => {
  it('starts with every kind of shop, the new ones with what is under them', async () => {
    const { body } = await request(app).get('/v1/catalog/categories').expect(200);
    expect(body.list).toHaveLength(FIRST_CATEGORIES.length);
    const under = (key: string) =>
      body.list.filter((c: { parent: string }) => c.parent === key).map((c: { label: string }) => c.label);
    expect(under('african_fashion')).toEqual(
      expect.arrayContaining([
        'Ankara dresses',
        'Kitenge clothing',
        'Kente clothing',
        'Dashikis',
        'Fabrics and textiles',
      ]),
    );
    expect(under('wines_spirits')).toHaveLength(6);
    expect(body.categories).toContain('african_fashion');
    // Hidden from customers while the rules for alcohol are off.
    expect(body.categories).not.toContain('wines_spirits');
    await setRules();
    expect((await request(app).get('/v1/catalog/categories')).body.categories).toContain('wines_spirits');
  });

  it('lets staff add, rename, order and switch off, with a record of each', async () => {
    const ops = await staff('super_admin');
    const add = (body: object) => ops.post('/v1/admin/categories', { icon: 'other', ...body });
    const made = (await add({ label: 'Tailors & Repairs' })).body.categories;
    expect(made.find((c: { label: string }) => c.label === 'Tailors & Repairs').key).toBe('tailors_repairs');
    await add({ label: 'Shoe repair', parent: 'tailors_repairs' }).then((r) => expect(r.status).toBe(201));
    expect((await add({ label: 'tailors repairs' })).status).toBe(409);
    expect((await add({ label: '!!' })).status).toBe(400);
    expect((await add({ label: 'Too deep', parent: 'shoe_repair' })).status).toBe(400);
    const change = (key: string, body: object) =>
      ops.patch(`/v1/admin/categories/${key}`, { reason, ...body });
    await change('tailors_repairs', { label: 'Tailors' }).expect(200);
    await change('tailors_repairs', { parent: 'fashion' }).expect(409);
    await change('gas', { active: false }).expect(200);
    const { body } = await request(app).get('/v1/catalog/categories');
    expect(body.categories).not.toContain('gas');
    expect(body.categories).toContain('tailors_repairs');
    // The gas shop is still there, and nobody new can choose it.
    expect((await list('category=gas')).map((b) => b.name)).toEqual(['Pwani Gas Depot']);
    const juma = await signIn(app, '0700000021', 'Juma');
    expect(await codeOf(juma.call('post', '/v1/me/applications', { ...businessForm, category: 'gas' }))).toBe(
      'NO_CATEGORY',
    );
    await openRole(juma, { ...businessForm, category: 'tailors_repairs' });
    await ops.put('/v1/admin/categories', { order: ['pharmacy', 'nonsense'], hidden: [] }).expect(400);
    await ops.put('/v1/admin/categories', { order: ['pharmacy'], hidden: ['pets'] }).expect(200);
    const shown = (await request(app).get('/v1/catalog/categories')).body.categories;
    expect([shown[0], shown.includes('pets')]).toEqual(['pharmacy', false]);
    expect(await AuditLog.count({ action: /categor/i })).toBeGreaterThanOrEqual(5);
  });

  it('keeps what is restricted for the owner of the platform to decide', async () => {
    const ops = await staff('operations');
    await ops.post('/v1/admin/categories', { label: 'Bookshops', icon: 'other' }).expect(201);
    const loophole = { label: 'Off licence', icon: 'wine', parent: 'wines_spirits' };
    await ops.post('/v1/admin/categories', loophole).expect(403);
    await ops.post('/v1/admin/categories', { ...loophole, restricted: true }).expect(201);
    await ops.patch('/v1/admin/categories/wine_shops', { restricted: false, reason }).expect(403);
    const viewer = await staff('read_only');
    expect((await viewer.get('/v1/admin/categories').expect(200)).body.mayRestrict).toBe(false);
    await viewer.post('/v1/admin/categories', { label: 'Nope', icon: 'other' }).expect(403);
  });

  it('takes a commission of its own', async () => {
    await oneIsEnough();
    const boss = await staff('super_admin');
    const rates = (await boss.get('/v1/admin/settings')).body.commission.byCategory;
    expect(rates.find((r: { category: string }) => r.category === 'african_fashion').pct).toBe(8);
    const body = { category: 'african_fashion', pct: 6, kind: 'standard', note: reason };
    await boss.post('/v1/admin/commission', body).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await CommissionRule.findOne({ category: 'african_fashion' }).orFail()).pct).toBe(6);
    expect((await boss.post('/v1/admin/commission', { ...body, category: 'no_such_kind' })).status).toBe(404);
  });

  it('refuses a kind that isn’t under the one chosen', async () => {
    const juma = await signIn(app, '0700000021', 'Juma');
    const apply = (category: string, subcategories: string[]) =>
      juma.call('post', '/v1/me/applications', { ...businessForm, category, subcategories });
    expect(await codeOf(apply('groceries', ['kente']))).toBe('NO_CATEGORY');
    expect(await codeOf(apply('kente', []))).toBe('NO_CATEGORY');
    await apply('african_fashion', ['kente', 'dashikis']).expect(201);
  });
});

describe('alcohol', () => {
  it('can’t be seen or bought until the rules are in place', async () => {
    await cornerShop();
    const menu = async () =>
      (await request(app).get(`/v1/catalog/businesses/${corner.id}/products`)).body.products.map(
        (p: { name: string }) => p.name,
      );
    expect(await menu()).toEqual(['Sugar 1kg']);
    expect((await request(app).get('/v1/catalog/products?q=Tusker')).body.products).toEqual([]);
    expect(await list('q=Tusker')).toEqual([]);
    expect(await codeOf(order(corner, [lager], { confirmAdult: true }))).toBe('RESTRICTED_OFF');
    expect(await sendLicence().then((r) => r.body.error.code)).toBe('RESTRICTED_OFF');
    // The rest of the shop goes on as before.
    const sugar = { productId: (await productNamed('Sugar 1kg')).id, qty: 1 };
    await order(corner, [sugar]).expect(201);
    expect(await events()).toEqual(['order_refused']);
  });

  it('can’t be switched on without the law behind it, or by one person', async () => {
    const boss = await staff('super_admin');
    const second = await staff('super_admin', 'second');
    const publish = (value: object, by = boss) =>
      by.put('/v1/admin/settings/restricted', { value, note: reason });
    for (const missing of [
      { ...RULES, legal: { ...RULES.legal, source: '' } },
      { ...RULES, legal: { ...RULES.legal, checkedBy: '' } },
      { ...RULES, legal: { ...RULES.legal, reviewBy: '' } },
      { ...RULES, licences: [] },
      { ...RULES, places: [] },
      { ...RULES, terms: '' },
      { ...RULES, minimumAge: 16 },
    ])
      expect((await publish(missing)).status, JSON.stringify(missing)).toBe(400);
    const asked = await publish(RULES).expect(200);
    expect(asked.body.waiting).toBeTruthy();
    expect((await boss.get('/v1/admin/restricted')).body.live).toBe(false);
    const decide = (by: Admin) =>
      by.post(`/v1/admin/requests/${asked.body.waiting}`, { approve: true, note: reason });
    await decide(boss).expect(403);
    await decide(second).expect(200);
    expect((await boss.get('/v1/admin/restricted')).body).toMatchObject({ live: true, blockers: [] });
    // Anyone who may do it can stop it, at once.
    expect((await publish({ ...RULES, on: false }).expect(200)).body.waiting).toBeUndefined();
    expect((await boss.get('/v1/admin/restricted')).body.live).toBe(false);
    expect(await Approval.count()).toBe(1);
    const ops = await staff('operations');
    await publish(RULES, ops).expect(403);
  });

  it('stops by itself on the day the rules were to be checked again', async () => {
    await licensed();
    const { version } = await terms(corner, [lager]);
    vi.setSystemTime(new Date('2027-06-02T09:00:00Z'));
    amina = await signIn(app, '0712345678');
    await Licence.updateMany({}, { $set: { expiresAt: new Date('2028-01-01') } });
    expect(await codeOf(order(corner, [lager], { confirmAdult: true, acceptTerms: version }))).toBe(
      'RESTRICTED_OFF',
    );
  });

  it('is only for a shop whose licence staff have checked', async () => {
    await setRules();
    await cornerShop();
    const buy = () => order(corner, [lager], { confirmAdult: true });
    expect(await codeOf(buy())).toBe('NOT_LICENSED');
    expect(await licences()).toMatchObject({ open: true, selling: false, needed: false, hiddenProducts: 1 });
    for (const [bad, code] of [
      [{ acceptTerms: 'old' }, 'TERMS_CHANGED'],
      [{ kind: 'A made-up licence' }, 'NO_LICENCE_KIND'],
      [{ expiresOn: '2026-12-01' }, 'EXPIRED'],
      [{ file: 'document/000000000000000000000000/x.pdf' }, 'BAD_FILE'],
    ] as const)
      expect((await sendLicence(owner, bad)).body.error?.code, code).toBe(code);
    const sent = await sendLicence();
    expect(sent.status).toBe(201);
    expect((await sendLicence()).body.error.code).toBe('ALREADY_PENDING');
    // Sending it, and accepting the terms, sells nothing.
    expect(await codeOf(buy())).toBe('NOT_LICENSED');
    const id = sent.body.licences[0].id;
    for (const role of ['operations', 'support', 'read_only', 'rider_ops'])
      expect((await approve(await staff(role), id)).status, role).toBe(403);
    const checker = await staff('verification');
    const link = await checker.post(`/v1/admin/licences/${id}/link`).expect(200);
    expect(link.body.url).toContain('signature=');
    expect(
      (
        await checker.post(`/v1/admin/licences/${id}/decide`, {
          decision: 'approve',
          expiresOn: '2027-03-31',
          checkedWith: '',
        })
      ).status,
    ).toBe(400);
    expect((await approve(checker, id, '2026-12-01')).status).toBe(400);
    await approve(checker, id).then((r) => expect(r.status).toBe(200));
    expect((await approve(checker, id)).status).toBe(409);
    expect((await licences()).selling).toBe(true);
    expect((await request(app).get('/v1/catalog/products?q=Tusker')).body.products[0]).toMatchObject({
      ageRestricted: true,
    });
    // Another shop with none still can't.
    const other = await shopNamed(/Wanjiku/);
    const wine = await Product.create({
      businessId: other.id,
      name: 'Red wine',
      section: 'Drinks',
      price: 900,
      stock: 9,
    });
    expect(await codeOf(order(other, [{ productId: wine.id, qty: 1 }]))).toBe('NOT_LICENSED');
  });

  it('asks for age, the terms, a permitted place and permitted hours', async () => {
    await Business.updateMany({}, { $set: { takesScheduled: true } });
    await licensed();
    const { version, minimumAge } = await terms(corner, [lager]);
    expect(minimumAge).toBe(21);
    const yes = { confirmAdult: true, acceptTerms: version };
    const buy = (extra: object = {}) => codeOf(order(corner, [lager], { ...yes, ...extra }));
    expect(await buy({ confirmAdult: false })).toBe('ADULT_ONLY');
    expect(await buy({ acceptTerms: undefined })).toBe('TERMS_CHANGED');
    expect(await buy({ acceptTerms: 'something else' })).toBe('TERMS_CHANGED');
    expect(await buy({ scheduledFor: '2026-12-23T06:00:00.000Z' })).toBe('NOT_NOW'); // Wednesday 09:00
    expect(await buy({ scheduledFor: '2026-12-27T09:00:00.000Z' })).toBe('NOT_NOW'); // Sunday noon
    await Address.updateOne({ id: addressId }, { $set: { estate: 'Nyali' } });
    expect(await buy()).toBe('NOT_ALLOWED_THERE');
    await Address.updateOne({ id: addressId }, { $set: { estate: 'Bamburi' } });
    // It wouldn't arrive before the hours end.
    vi.setSystemTime(new Date('2026-12-22T16:30:00Z'));
    await amina.renew();
    expect(await buy()).toBe('NOT_NOW');
    vi.setSystemTime(NOON);
    const placed = await order(corner, [lager], yes).expect(201);
    expect(placed.body.idAge).toBe(21);
    const kinds = await events();
    expect(kinds.filter((k) => k === 'order_refused')).toHaveLength(7);
    expect(kinds).toContain('order_placed');
    expect((await RestrictedEvent.findOne({ kind: 'order_placed' }).orFail()).detail).toContain(version);
  });

  it('is found by its name, however the shop lists it', async () => {
    await setRules();
    const shop = await shopNamed(/Wanjiku/);
    const wanjiku = await signIn(app, '0722000001');
    await wanjiku.call('post', '/v1/me/role', { role: 'business' }).expect(200);
    const add = async (name: string) =>
      (
        await wanjiku
          .call('post', '/v1/business/products', { name, section: 'Drinks', price: 300, stock: 5 })
          .expect(201)
      ).body;
    const gin = await add('Local GIN 250ml');
    const ale = await add('Stoney ginger beer');
    expect([gin.restricted, ale.restricted]).toEqual([true, true]);
    // The name of a town or a person isn't a drink.
    expect((await add('Virgin coconut oil')).restricted).toBe(false);
    const ops = await staff('operations');
    await ops.post(`/v1/admin/products/${ale.id}`, { action: 'age_clear', reason }).expect(403);
    const boss = await staff('super_admin');
    await boss.post(`/v1/admin/products/${ale.id}`, { action: 'age_clear', reason }).expect(200);
    await order(shop, [{ productId: ale.id, qty: 1 }]).expect(201);
    // Renaming it is looked at afresh.
    const renamed = await wanjiku.call('put', `/v1/business/products/${ale.id}`, {
      name: 'Tusker beer',
      section: 'Drinks',
      price: 300,
    });
    expect([renamed.status, renamed.body.restricted]).toEqual([200, true]);
    // What was marked can't be unmarked by the shop.
    await boss.post(`/v1/admin/products/${gin.id}`, { action: 'age', reason }).expect(200);
    const plain = await wanjiku.call('put', `/v1/business/products/${gin.id}`, {
      name: 'Clear drink',
      section: 'Drinks',
      price: 300,
      ageRestricted: false,
    });
    expect(plain.body).toMatchObject({ ageRestricted: true, restricted: true });
  });

  it('keeps a shop that is for it out of sight until it is licensed', async () => {
    await setRules();
    const juma = await signIn(app, '0700000021', 'Juma');
    await openRole(juma, {
      ...businessForm,
      name: 'Juma Wines',
      category: 'wines_spirits',
      ...{ subcategories: ['wine_shops'] },
    });
    const shop = await shopNamed(/Juma Wines/);
    const seen = async () => (await list()).some((b) => b.id === shop.id);
    expect(await seen()).toBe(false);
    await request(app).get(`/v1/catalog/businesses/${shop.id}`).expect(404);
    expect(await licences(juma)).toMatchObject({ needed: true, selling: false });
    // It can't take itself out of the kinds that need one.
    expect(await codeOf(juma.call('patch', '/v1/business/me', { subcategories: ['soft_drinks'] }))).toBe(
      'ASK_KIOSK',
    );
    const { body } = await sendLicence(juma);
    await approve(await staff('verification'), body.licences[0].id);
    expect(await seen()).toBe(true);
    // Everything in it counts, whatever it is called.
    const { body: snack } = await juma.call('post', '/v1/business/products', {
      name: 'House special',
      section: 'Bar',
      price: 300,
      stock: 4,
    });
    expect(snack.restricted).toBe(true);
  });

  it('stops the moment a licence runs out, pauses the shop, and starts again with a new one', async () => {
    await licensed();
    await Business.updateOne(
      { id: corner.id },
      { $set: { category: 'wines_spirits', subcategories: ['beer_distributors'] } },
    );
    const { version } = await terms(corner, [lager]);
    const yes = { confirmAdult: true, acceptTerms: version };
    await order(corner, [lager], yes).expect(201);
    vi.setSystemTime(new Date('2027-03-25T09:00:00Z'));
    await runMoneyJobs(deps);
    await runMoneyJobs(deps);
    expect(deps.sent.filter((s) => s.message.includes('runs out on 2027-03-31'))).toHaveLength(1);
    // Before any job has run.
    vi.setSystemTime(new Date('2027-04-01T09:00:00Z'));
    amina = await signIn(app, '0712345678');
    owner = await signIn(app, '0722000007', undefined, 'business');
    expect(await codeOf(order(corner, [lager], yes))).toBe('NOT_LICENSED');
    await runMoneyJobs(deps);
    const now = () => Business.findById(corner.id).orFail();
    expect(await now()).toMatchObject({ status: 'suspended', open: false, licenceStop: true });
    expect((await Licence.findOne().orFail()).status).toBe('expired');
    expect(await events()).toEqual(expect.arrayContaining(['licence_expired', 'shop_stopped']));
    // Nobody can open it again by hand, and its owner can still send the new licence.
    const boss = await staff('super_admin');
    expect(
      (await boss.post(`/v1/admin/businesses/${corner.id}/status`, { status: 'active', reason })).body.error
        .code,
    ).toBe('NO_LICENCE');
    const { body } = await sendLicence(owner, { number: 'TL-0092', expiresOn: '2028-03-31' });
    const checking = await staff('verification', 'second.checker');
    await approve(checking, body.licences[0].id, '2028-03-31').then((r) => expect(r.status).toBe(200));
    expect(await now()).toMatchObject({ status: 'active', licenceStop: false });
    expect((await events()).at(-1)).toBe('shop_restored');
  });

  it('lets staff withdraw a licence at once', async () => {
    const checker = await licensed();
    const { id } = await Licence.findOne().orFail();
    await checker.post(`/v1/admin/licences/${id}/withdraw`, { reason: 'Sold to a child' }).expect(200);
    expect(await codeOf(order(corner, [lager]))).toBe('NOT_LICENSED');
    // A corner shop goes on selling sugar.
    expect((await Business.findById(corner.id).orFail()).status).toBe('active');
    await checker.post(`/v1/admin/licences/${id}/withdraw`, { reason }).expect(409);
  });

  it('is handed over only after ID is checked, inside the hours', async () => {
    await licensed();
    const { version } = await terms(corner, [lager]);
    const { body } = await order(corner, [lager], { confirmAdult: true, acceptTerms: version }).expect(201);
    const move = (what: object) => owner.call('post', `/v1/business/orders/${body.id}/status`, what);
    for (const status of ['accepted', 'preparing']) await move({ status }).expect(200);
    await move({ status: 'ready', deliveryMode: 'own_staff' }).expect(200);
    await move({ status: 'on_the_way' }).expect(200);
    expect(await codeOf(move({ status: 'delivered' }))).toBe('CHECK_ID');
    vi.setSystemTime(new Date('2026-12-22T18:00:00Z')); // 21:00
    await owner.renew();
    expect(await codeOf(move({ status: 'delivered', idChecked: true, pin: body.deliveryPin }))).toBe(
      'PAST_HOURS',
    );
    vi.setSystemTime(new Date('2026-12-22T10:00:00Z'));
    await move({ status: 'delivered', idChecked: true, pin: body.deliveryPin }).expect(200);
    expect((await Order.findById(body.id).orFail()).idCheckedAt).toBeInstanceOf(Date);
    expect((await events()).at(-1)).toBe('id_checked');
  });

  it('comes back when a rider finds nobody old enough', async () => {
    await licensed();
    const { version } = await terms(corner, [lager]);
    const placed = async () =>
      (await order(corner, [lager], { confirmAdult: true, acceptTerms: version }).expect(201)).body;
    const kevin = await signIn(app, '0798551220');
    await kevin.call('post', '/v1/me/role', { role: 'rider' }).expect(200);
    await kevin
      .call('post', '/v1/rider/status', { status: 'online', location: { lng: 39.744, lat: -3.947 } })
      .expect(200);
    const ride = async (id: string) => {
      for (const status of ['accepted', 'preparing'])
        await owner.call('post', `/v1/business/orders/${id}/status`, { status }).expect(200);
      await owner
        .call('post', `/v1/business/orders/${id}/status`, { status: 'ready', deliveryMode: 'kiosk_rider' })
        .expect(200);
      const [job] = (await kevin.call('get', '/v1/rider/jobs').expect(200)).body.offers;
      await kevin.call('post', `/v1/rider/jobs/${job.id}/accept`).expect(200);
      return (await kevin.call('post', `/v1/rider/jobs/${job.id}/pickup`).expect(200)).body;
    };
    const first = await placed();
    expect((await ride(first.id)).drops[0].idAge).toBe(21);
    const drop = (id: string, how: string, what: object) =>
      kevin.call('post', `/v1/rider/drops/${id}/${how}`, what);
    expect(await codeOf(drop(first.id, 'confirm', { pin: first.deliveryPin }))).toBe('CHECK_ID');
    await drop(first.id, 'confirm', { pin: first.deliveryPin, idChecked: true }).expect(200);
    const stock = (await Product.findById(lager.productId).orFail()).stock;
    const second = await placed();
    await ride(second.id);
    await drop(second.id, 'fail', { reason: 'no_id' }).expect(200);
    expect((await Product.findById(lager.productId).orFail()).stock).toBe(stock);
    expect((await RestrictedEvent.findOne({ kind: 'not_handed_over' }).orFail()).detail).toBe('no_id');
    const watch = await staff('rider_ops');
    const { body } = await watch.get('/v1/admin/restricted').expect(200);
    expect(body.figures).toMatchObject({ licensedShops: 1, refusedAtDoor: 1, openOrders: 0 });
    expect(body.orders).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain('Amina');
    await (await staff('support')).get('/v1/admin/restricted').expect(403);
    await settled();
  });
});

describe('where a shop delivers', () => {
  let shop: Shop;
  let boss: Client;
  let sugar: object;
  beforeEach(async () => {
    shop = await shopNamed(/Mtwapa/);
    sugar = { productId: (await productNamed('Sugar 1kg')).id, qty: 1 };
    boss = await signIn(app, '0722000007');
    await boss.call('post', '/v1/me/role', { role: 'business' }).expect(200);
  });
  const set = (body: object) => boss.call('patch', '/v1/business/me', body);
  const listed = async (query: string) => (await list(query)).some((b) => b.id === shop.id);

  it('is within its own distance', async () => {
    await order(shop, [sugar]).expect(201);
    expect(await listed('to=Bamburi')).toBe(true);
    expect((await set({ radiusKm: 1 }).expect(200)).body.radiusKm).toBe(1);
    expect(await codeOf(order(shop, [sugar]))).toBe('OUT_OF_AREA');
    expect(await listed('to=Bamburi')).toBe(false);
    expect(await listed('near=39.7195,-3.9945')).toBe(false);
    expect(await listed('to=Mtwapa')).toBe(true);
    // They can still come and fetch it.
    expect(await listed('to=Bamburi&fulfilment=pickup')).toBe(true);
    await order(shop, [sugar], { fulfilment: 'pickup' }).expect(201);
    await set({ radiusKm: null }).expect(200);
    await order(shop, [sugar]).expect(201);
    await set({ radiusKm: 0 }).expect(400);
  });

  it('is in the neighbourhoods it chose', async () => {
    expect(await codeOf(set({ areas: ['Atlantis'] }))).toBe('NO_ZONE');
    await set({ areas: ['Mtwapa', 'Kisauni'] }).expect(200);
    expect(await codeOf(order(shop, [sugar]))).toBe('OUT_OF_AREA');
    expect([await listed('to=Bamburi'), await listed('to=Kisauni')]).toEqual([false, true]);
    await set({ areas: ['Bamburi'] }).expect(200);
    await order(shop, [sugar]).expect(201);
  });

  it('is never past KIOSK’s own limit, or in a zone that is closed', async () => {
    await set({ radiusKm: 100 }).expect(200);
    await Address.updateOne(
      { id: addressId },
      { $set: { location: { type: 'Point', coordinates: [39.6, -4.6] } } },
    );
    expect(await codeOf(order(shop, [sugar]))).toBe('TOO_FAR');
    expect(await listed('near=39.6,-4.6')).toBe(false);
    await Address.updateOne({ id: addressId }, { $unset: { location: 1 } });
    await Zone.updateOne({ estate: 'Bamburi' }, { $set: { active: false } });
    expect(await codeOf(order(shop, [sugar]))).toBe('NO_DELIVERY');
    expect(await listed('to=Bamburi')).toBe(false);
  });

  it('is at the hours it chose, while the shop itself stays open', async () => {
    await Business.updateMany({}, { $set: { takesScheduled: true } });
    await set({ deliveryHours: { from: '14:00', to: '18:00' } }).expect(200);
    expect(await codeOf(order(shop, [sugar]))).toBe('NO_DELIVERY_NOW');
    await order(shop, [sugar], { fulfilment: 'pickup' }).expect(201);
    await order(shop, [sugar], { scheduledFor: '2026-12-22T12:30:00.000Z' }).expect(201); // 15:30
    await set({ deliveryHours: { from: '14:00', to: '14:00' } }).expect(400);
  });

  it('needs a way of getting there that the shop offers', async () => {
    await set({ deliveryModes: ['pickup'] }).expect(200);
    expect(await codeOf(order(shop, [sugar]))).toBe('PICKUP_ONLY');
    expect(await listed('to=Bamburi')).toBe(false);
    await set({ deliveryModes: ['own_staff'] }).expect(200);
    expect(await codeOf(order(shop, [sugar], { fulfilment: 'pickup' }))).toBe('NO_PICKUP');
    expect(await listed('fulfilment=pickup')).toBe(false);
  });

  it('costs the same in the list, in the basket and on the order', async () => {
    const card = (await list('to=Bamburi&near=39.7195,-3.9945')).find((b) => b.id === shop.id)!;
    const { body: quoted } = await amina
      .call('post', '/v1/customer/orders/quote', {
        businessId: shop.id,
        items: [sugar],
        fulfilment: 'delivery',
        addressId,
      })
      .expect(200);
    const placed = await order(shop, [sugar]).expect(201);
    expect(quoted.deliveryFee).toBeGreaterThan(60);
    expect([card.deliveryFee, placed.body.deliveryFee]).toEqual([quoted.deliveryFee, quoted.deliveryFee]);
    // A price made up on the phone changes nothing.
    const cheat = await order(shop, [{ ...sugar, unitPrice: 1 }], { deliveryFee: 0 }).expect(201);
    expect(cheat.body.total).toBe(placed.body.total);
    expect(await codeOf(order(shop, [sugar], { expectedTotal: 1 }))).toBe('PRICE_CHANGED');
  });

  it('can be done by the shop’s own staff, by name', async () => {
    const grace = await signIn(app, '0700000031', 'Grace Achieng');
    await joinStaff(grace, shop.id, 'order_manager');
    const { staff: team } = (await boss.call('get', '/v1/business/carriers').expect(200)).body;
    const member = team.find((s: { name: string }) => s.name === 'Grace Achieng');
    const { body } = await order(shop, [sugar]).expect(201);
    const move = (what: object) => boss.call('post', `/v1/business/orders/${body.id}/status`, what);
    for (const status of ['accepted', 'preparing']) await move({ status }).expect(200);
    await move({ status: 'ready', deliveryMode: 'own_staff' }).expect(200);
    const stranger = await Staff.findOne({ businessId: { $ne: shop.id } }).orFail();
    await move({ status: 'on_the_way', staffId: stranger.id }).expect(404);
    expect((await move({ status: 'on_the_way', staffId: member.id }).expect(200)).body.carrier).toBe(
      'Grace Achieng',
    );
    expect((await amina.call('get', `/v1/customer/orders/${body.id}`)).body.carrier).toBe('Grace');
    await move({ status: 'delivered', pin: body.deliveryPin }).expect(200);
    expect(await Rider.count({ status: 'on_job' as never })).toBe(0);
  });
});

describe('clothes', () => {
  let shop: Shop;
  let tailor: Client;
  const dress = {
    name: 'Ankara wrap dress',
    section: 'Dresses',
    price: 2500,
    fabric: 'Cotton wax print',
    finalSale: true,
    variants: [
      { label: 'M / Blue', size: 'M', colour: 'Blue', price: 2500, stock: 2 },
      { label: 'L / Blue', size: 'L', colour: 'Blue', price: 2700, stock: 1 },
      { label: 'M / Red', size: 'M', colour: 'Red', price: 2500, stock: 0 },
    ],
  };
  beforeEach(async () => {
    tailor = await signIn(app, '0700000041', 'Halima Yusuf');
    await openRole(tailor, {
      ...businessForm,
      name: 'Halima Designs',
      category: 'african_fashion',
      ...{ subcategories: ['ankara_dresses', 'custom_outfits'] },
    });
    await tailor
      .call('patch', '/v1/business/me', { returnsPolicy: 'Exchange within 3 days if unworn.' })
      .expect(200);
    await tailor.call('post', '/v1/business/open', { open: true }).expect(200);
    shop = await shopNamed(/Halima/);
  });
  const add = async (body: object = dress) =>
    (await tailor.call('post', '/v1/business/products', body).expect(201)).body as {
      id: string;
      stock: number;
      images: string[];
      variants: { label: string; stock: number }[];
    };
  const counts = async (id: string) => {
    const p = await Product.findById(id).orFail();
    return [p.stock, ...p.variants.map((v) => v.stock)];
  };

  it('come in sizes and colours, each with its own price and count', async () => {
    const { id } = await add();
    expect(await counts(id)).toEqual([3, 2, 1, 0]);
    const [shown] = (await request(app).get(`/v1/catalog/businesses/${shop.id}/products`)).body.products;
    expect(shown).toMatchObject({ fabric: 'Cotton wax print', finalSale: true, inStock: true });
    expect(shown.variants.map((v: { inStock: boolean }) => v.inStock)).toEqual([true, true, false]);
    const front = (await request(app).get(`/v1/catalog/businesses/${shop.id}`)).body;
    expect(front.returnsPolicy).toBe('Exchange within 3 days if unworn.');
    const want = (variant?: string, qty = 1) => order(shop, [{ productId: id, variant, qty }]);
    expect(await codeOf(want())).toBe('BASKET_CHANGED');
    expect(await codeOf(want('XL / Blue'))).toBe('BASKET_CHANGED');
    expect(await codeOf(want('M / Red'))).toBe('OUT_OF_STOCK');
    const { body } = await want('L / Blue').expect(201);
    expect([body.subtotal, body.items[0].variant]).toEqual([2700, 'L / Blue']);
    expect(await counts(id)).toEqual([2, 2, 0, 0]);
    await amina.call('post', `/v1/customer/orders/${body.id}/cancel`).expect(200);
    expect(await counts(id)).toEqual([3, 2, 1, 0]);
    // The last one goes to one person.
    const both = await Promise.all([want('L / Blue'), want('L / Blue')]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await counts(id)).toEqual([2, 2, 0, 0]);
    expect(await StockMove.count({ productId: id, variant: 'L / Blue' })).toBe(3);
  });

  it('are counted by size at the counter and in the stock room', async () => {
    const { id } = await add();
    const adjust = (body: object) => tailor.call('post', `/v1/business/inventory/${id}/adjust`, body);
    expect(await codeOf(adjust({ change: 5, reason: 'restock' }))).toBe('NO_SIZE');
    await adjust({ change: 5, reason: 'restock', variant: 'M / Red' }).expect(200);
    await tailor
      .call('post', '/v1/business/counter-sales', {
        clientKey: randomUUID(),
        method: 'cash',
        items: [{ productId: id, variant: 'M / Red', qty: 2 }],
      })
      .expect(201);
    expect(await counts(id)).toEqual([6, 2, 1, 3]);
    // Editing the listing never changes a count by the way, and a new size starts with its own.
    const edited = [
      ...dress.variants.slice(0, 2).map((v) => ({ ...v, stock: 99 })),
      { label: 'S / Blue', size: 'S', colour: 'Blue', price: 2300, stock: 4 },
    ];
    await tailor.call('put', `/v1/business/products/${id}`, { ...dress, variants: edited }).expect(200);
    expect(await counts(id)).toEqual([7, 2, 1, 4]);
    expect(await StockMove.findOne({ productId: id }).sort({ createdAt: -1, id: -1 }).orFail()).toMatchObject(
      { change: 1, balance: 7 },
    );
    expect(
      (
        await tailor.call('post', '/v1/business/products', {
          ...dress,
          variants: [
            { label: 'A', price: 1, stock: 1 },
            { label: 'B', price: 1 },
          ],
        })
      ).status,
    ).toBe(400);
  });

  it('have several photos, in the shop’s order', async () => {
    const [a, b, c] = [
      await upload(tailor, 'product'),
      await upload(tailor, 'product'),
      await upload(tailor, 'product'),
    ];
    const made = await add({ ...dress, images: [a, b] });
    expect(made.images).toEqual([`/v1/photos/${a}`, `/v1/photos/${b}`]);
    const { body } = await tailor
      .call('put', `/v1/business/products/${made.id}`, {
        ...dress,
        images: [c, made.images[1], made.images[0]],
      })
      .expect(200);
    expect(body.images).toEqual([c, b, a].map((k) => `/v1/photos/${k}`));
    // Left out, they stay. Someone else's can't be used.
    expect((await tailor.call('put', `/v1/business/products/${made.id}`, dress)).body.images).toHaveLength(3);
    expect(
      (
        await tailor.call('put', `/v1/business/products/${made.id}`, {
          ...dress,
          images: ['product/000000000000000000000000/x.jpg'],
        })
      ).body.error.code,
    ).toBe('BAD_FILE');
  });

  const suit = {
    name: 'Agbada, made for you',
    section: 'Custom',
    price: 9000,
    makeDays: 14,
    measurements: ['Chest', 'Height'],
  };
  it('can be made to measure, in the time the tailor needs', async () => {
    const { id } = await add(suit);
    const want = (extra: object = {}, rest: object = {}) =>
      order(shop, [{ productId: id, qty: 1, ...extra }], rest);
    expect(await codeOf(want())).toBe('MEASUREMENTS');
    expect(await codeOf(want({ measurements: { Chest: '102 cm' } }))).toBe('MEASUREMENTS');
    const measurements = { Chest: '102 cm', Height: '180 cm' };
    const { body: quoted } = await amina.call('post', '/v1/customer/orders/quote', {
      businessId: shop.id,
      items: [{ productId: id, qty: 1, measurements }],
      fulfilment: 'delivery',
      addressId,
    });
    expect(quoted.makeDays).toBe(14);
    const { body } = await want({ measurements }).expect(201);
    expect(body.scheduledFor).toBe('2027-01-05T09:00:00.000Z');
    expect(body.items[0]).toMatchObject({
      madeToOrder: true,
      measurements: [
        { label: 'Chest', value: '102 cm' },
        { label: 'Height', value: '180 cm' },
      ],
    });
    // The tailor sees them; nothing was taken from a shelf.
    const seen = (await tailor.call('get', `/v1/business/orders/${body.id}`).expect(200)).body;
    expect(seen.items[0].measurements).toHaveLength(2);
    expect(await StockMove.count({ productId: id })).toBe(0);
    await tailor
      .call('post', `/v1/business/orders/${body.id}/status`, { status: 'rejected', reason: 'No cloth' })
      .expect(200);
    expect((await Product.findById(id).orFail()).stock).toBe(0);
    // Later than it can be ready is fine; sooner isn't possible.
    const later = await want({ measurements }, { scheduledFor: '2027-01-20T09:00:00.000Z' }).expect(201);
    expect(later.body.scheduledFor).toBe('2027-01-20T09:00:00.000Z');
    const sooner = await want({ measurements }, { scheduledFor: '2026-12-23T09:00:00.000Z' }).expect(201);
    expect(sooner.body.scheduledFor).toBe('2027-01-05T09:00:00.000Z');
    expect(await codeOf(want({ measurements }, { scheduledFor: '2027-06-20T09:00:00.000Z' }))).toBe(
      'BAD_TIME',
    );
  });

  it('ordered at night are ready when the shop is next open', async () => {
    const { id } = await add({ ...suit, measurements: [] });
    vi.setSystemTime(new Date('2026-12-22T20:00:00Z')); // 23:00
    await amina.renew();
    // A closed shop takes nothing until it says that it takes orders for later.
    expect(await codeOf(order(shop, [{ productId: id, qty: 1 }]))).toBe('CLOSED');
    await Business.updateOne({ id: shop.id }, { $set: { takesScheduled: true } });
    const { body } = await order(shop, [{ productId: id, qty: 1 }]).expect(201);
    expect(body.scheduledFor).toBe('2027-01-06T04:00:00.000Z'); // 07:00
  });

  it('forget someone’s measurements with their account', async () => {
    const { id } = await add(suit);
    const { body } = await order(shop, [
      { productId: id, qty: 1, measurements: { Chest: '102 cm', Height: '180 cm' } },
    ]).expect(201);
    await Order.updateMany({}, { $set: { status: 'delivered' } });
    await amina.call('delete', '/v1/me', { confirmPhone: '0712345678' }).expect(200);
    await purgeDeletedAccounts(deps, new Date('2027-03-01'));
    const [item] = (await Order.findById(body.id).orFail()).items;
    expect(item).toMatchObject({ name: suit.name, unitPrice: 9000 });
    expect(item).not.toHaveProperty('measurements');
  });
});

it('knows every first category once, each with a parent that is there', async () => {
  const keys = FIRST_CATEGORIES.map((c) => c.key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const c of FIRST_CATEGORIES) if (c.parent) expect(keys).toContain(c.parent);
  expect(await CategoryRow.count()).toBe(keys.length);
});
