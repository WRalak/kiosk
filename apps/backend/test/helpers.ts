import { TEST_OTP, type Role, type StaffRole } from '@kiosk/shared-types';
import { normalisePhone, type Me, type Registration } from '@kiosk/validation';
import type { Express } from 'express';
import request from 'supertest';
import { createApp, createDeps, type Deps } from '../src/app';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';
import { ConfigVersion } from '../src/models/finance';
import { configAt } from '../src/services/config';
import { AdminUser } from '../src/models/admin';
import { OtpCode, RoleGrant } from '../src/models/identity';
import { Order, Staff } from '../src/models/marketplace';
import { Payment } from '../src/models/payments';
import { hashPassword } from '../src/services/admin-auth';
import { newTotpSecret, totpAt, totpStep } from '../src/services/crypto';

export const baseEnv = {
  KIOSK_ENV: 'development',
  DATABASE_URL: 'postgresql://localhost/unused',
  CORS_ORIGINS: 'http://localhost:3001',
  SESSION_PEPPER: 'test-pepper-'.repeat(4),
  ADMIN_SERVICE_TOKEN: 'test-service-token-'.repeat(3),
  LOG_LEVEL: 'silent',
};

export const productionEnv = {
  ...baseEnv,
  KIOSK_ENV: 'production',
  DARAJA_ENV: 'production',
  DARAJA_CONSUMER_KEY: 'x',
  DARAJA_CONSUMER_SECRET: 'x',
  DARAJA_SHORTCODE: '600000',
  DARAJA_PASSKEY: 'x',
  DARAJA_CALLBACK_BASE_URL: 'https://api.example.test',
  MPESA_CALLBACK_SECRET: 'x'.repeat(32),
  DARAJA_INITIATOR: 'x',
  DARAJA_SECURITY_CREDENTIAL: 'x',
  AT_API_KEY: 'x',
  AT_USERNAME: 'kiosk',
  S3_ENDPOINT: 'https://s3.example.test',
  S3_BUCKET: 'x',
  S3_ACCESS_KEY: 'x',
  S3_SECRET_KEY: 'x',
  CORS_ORIGINS: 'https://admin.example.test',
  ALERT_PHONES: '0700000099',
};

export interface TestDeps extends Deps {
  sent: { phone: string; message: string }[];
}

const later: Promise<unknown>[] = [];
export const settled = () => Promise.all(later.splice(0));

export function testDeps(overrides: Record<string, string> = {}, base = baseEnv): TestDeps {
  const env = loadEnv({ ...base, ...overrides });
  const sent: TestDeps['sent'] = [];
  return {
    ...createDeps(env, createLogger(env)),
    sent,
    push: async () => 'sent',
    // Kept, so a test can wait for work done after the response.
    background: (work) => void later.push(work.catch(() => undefined)),
    sms: { send: async (phone, message) => void sent.push({ phone, message }) },
  };
}

export const testApp = (overrides: Record<string, string> = {}) => createApp(testDeps(overrides));

export const businessForm = {
  role: 'business',
  name: 'Mama Wanjiku Kiosk',
  category: 'groceries',
  estate: 'Bamburi',
  landmark: 'Opposite Bamburi Total',
  opensAt: '07:00',
  closesAt: '21:00',
  deliveryModes: ['kiosk_rider'],
  phone: '0722000009',
  till: '5123456',
  kraPin: 'A123456789B',
};
export const riderForm = { role: 'rider', vehicle: 'motorbike', plate: 'KMFA 123B', estate: 'Nyali' };

/** Signs in through the real endpoints and gives the account a name. */
export async function signIn(app: Express, phone: string, name = 'Amina Hassan', from?: Role) {
  await OtpCode.deleteMany({ phone: normalisePhone(phone)! });
  await request(app).post('/v1/auth/otp').send({ phone }).expect(200);
  const res = await request(app)
    .post('/v1/auth/verify')
    .send({ phone, code: TEST_OTP, ...(from && { app: from }) })
    .expect(200);
  let { token, refreshToken } = res.body as { token: string; refreshToken: string };
  const call = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => {
    const req = request(app)[method](path).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  /** What the app does by itself when its key has run out, for tests that move the clock. */
  const renew = async () => {
    const next = await request(app).post('/v1/auth/refresh').send({ refreshToken }).expect(200);
    ({ token, refreshToken } = next.body as { token: string; refreshToken: string });
  };
  if (!res.body.me.name) await call('patch', '/v1/me', { name }).expect(200);
  return {
    token,
    refreshToken,
    renew,
    call,
    me: res.body.me as Me,
    isNew: res.body.isNew as boolean,
  };
}
export type Client = Awaited<ReturnType<typeof signIn>>;

/** Applies, is approved, and opens the role. */
export async function openRole(client: Client, form: typeof businessForm | typeof riderForm) {
  await client.call('post', '/v1/me/applications', form).expect(201);
  await client.call('post', `/v1/me/applications/${form.role}/test-approve`).expect(200);
  const res = await client.call('post', '/v1/me/role', { role: form.role }).expect(200);
  return res.body as Me;
}

/** Everything a new registration asks, filled in. */
export const shopRegistration = {
  ownerName: 'Wanjiku Kamau',
  mpesaPhone: '0722 000 001',
  email: '',
  name: 'Mama Wanjiku Kiosk',
  category: 'groceries',
  subcategories: [],
  phone: '0722000009',
  altName: 'Peter Kamau',
  altPhone: '0733000001',
  estate: 'Bamburi',
  town: 'Mombasa',
  county: 'Mombasa',
  landmark: 'Opposite Bamburi Total',
  pin: { lng: 39.7167, lat: -3.9989 },
  opensAt: '07:00',
  closesAt: '21:00',
  deliveryModes: ['kiosk_rider'],
  tillKind: 'till',
  till: '5123456',
  kraPin: 'A123456789B',
  permit: 'yes',
  noPermitWhy: '',
};
export const riderRegistration = {
  legalName: 'Kevin Otieno',
  email: 'kevin@example.test',
  estate: 'Nyali',
  home: 'House 4, Links Road',
  areas: ['Nyali', 'Bamburi'],
  vehicle: 'motorbike',
  plate: 'KMFA 123B',
  model: 'Boxer 150, red',
  emergencyName: 'Mary Otieno',
  emergencyPhone: '0733000002',
  kinName: 'Mary Otieno',
  kinPhone: '0733000002',
  kinRelation: 'Sister',
  payName: 'Kevin Otieno',
  payPhone: '0798551220',
};
export const PAPERS = {
  business: ['national_id', 'shop_front', 'business_permit'],
  rider: ['national_id', 'national_id_back', 'profile_photo', 'driving_licence', 'insurance'],
};
/** Fills in the whole registration and saves it, without sending it. */
export async function fillIn(
  app: Express,
  who: Client,
  role: 'business' | 'rider',
  extra: { form?: object; idNumber?: string; papers?: string[] } = {},
) {
  const documents = [];
  for (const type of extra.papers ?? PAPERS[role])
    documents.push({ type, key: await sendPhoto(app, who, 'document') });
  const body = {
    step: 5,
    form: { ...(role === 'business' ? shopRegistration : riderRegistration), ...extra.form },
    idNumber: extra.idNumber ?? '29384756',
    documents,
  };
  await who.call('put', `/v1/me/registration/${role}/registration`, body).expect(200);
  return body;
}
export async function register(...[app, who, role, extra]: Parameters<typeof fillIn>) {
  await fillIn(app, who, role, extra);
  const { body } = await who.call('post', `/v1/me/registration/${role}/registration/submit`).expect(200);
  return body.registration as Registration;
}
type Session_ = Awaited<ReturnType<Awaited<ReturnType<typeof createAdmin>>['signIn']>>;
/** The only registration that waits, as staff find it. */
export const waitingId = async (staff: Session_, role: 'business' | 'rider'): Promise<string> =>
  (await staff.get(`/v1/admin/applications?role=${role}`).expect(200)).body.rows[0].id;
export const CHECKED = {
  business: ['identity', 'shop', 'permit', 'payment'],
  rider: ['identity', 'transport', 'areas', 'payment'],
};

/** Puts a second person on a business's staff, as the owner will be able to from phase 6. */
export async function joinStaff(client: Client, businessId: string, staffRole: StaffRole) {
  await Staff.create({ accountId: client.me.id, businessId, staffRole });
  await RoleGrant.create({
    accountId: client.me.id,
    role: 'business',
    status: 'approved',
    businessId,
    staffRole,
  });
  await client.call('post', '/v1/me/role', { role: 'business' }).expect(200);
}

let orderNumber = 1;
export const createOrder = (businessId: string, customerId: string, extra: object = {}) =>
  Order.create({
    number: `K-${orderNumber++}`,
    businessId,
    customerId,
    items: [],
    subtotal: 100,
    deliveryFee: 60,
    discount: 0,
    total: 160,
    paymentMethod: 'cash',
    ...extra,
  });

/** For tests about what happens after a yes: nothing needs a second person. */
export const oneIsEnough = async () => {
  const value = {
    ...(await configAt('approvals')),
    refundOver: 1_000_000,
    correctionOver: 1_000_000,
    pricing: false,
    staff: false,
  };
  await ConfigVersion.create({ key: 'approvals', value, effectiveFrom: new Date(), by: 'test' });
};

/** `who` tells two people with the same role apart. */
export async function createAdmin(deps: Deps, role: string, who: string = role) {
  const secret = newTotpSecret();
  const password = 'correct horse battery';
  const email = `${who}@kiosk.co.ke`;
  const user = await AdminUser.create({
    email,
    name: who,
    role,
    passwordHash: await hashPassword(password),
    totpSecret: deps.vault.encrypt(secret),
  });
  const service = { 'X-Service-Token': deps.env.ADMIN_SERVICE_TOKEN };
  const code = (offset = 0) => totpAt(secret, totpStep() + offset);
  const attempt = (app: Express, body: object = {}) =>
    request(app)
      .post('/v1/admin/auth/sign-in')
      .set(service)
      .send({ email, password, code: code(), ...body });
  return {
    user,
    code,
    attempt,
    signIn: async (app: Express) => {
      const res = await attempt(app).expect(200);
      const headers = { ...service, Authorization: `Bearer ${res.body.token}` };
      return {
        headers,
        get: (path: string) => request(app).get(path).set(headers),
        post: (path: string, body: object = {}) => request(app).post(path).set(headers).send(body),
        put: (path: string, body: object = {}) => request(app).put(path).set(headers).send(body),
        patch: (path: string, body: object = {}) => request(app).patch(path).set(headers).send(body),
      };
    },
  };
}

/** Sends a small photo through a one-time link, and gives back its key. */
export const sendProof = (app: Express, who: Client) => sendPhoto(app, who, 'proof');
export async function sendPhoto(app: Express, who: Client, purpose: string): Promise<string> {
  const data = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('the rest of the file')]);
  const { body } = await who
    .call('post', '/v1/uploads', { purpose, contentType: 'image/jpeg', size: data.length })
    .expect(201);
  const url = new URL(body.url);
  await request(app)
    .put(url.pathname + url.search)
    .set('Content-Type', 'image/jpeg')
    .send(data)
    .expect(200);
  return body.key;
}

/** Pays for an order the way the server does: a payment the provider confirmed, and then the order. */
export async function payFor(orderId: string, set: object = {}) {
  const order = await Order.findById(orderId).orFail();
  const payment = await Payment.create({
    orderId,
    amount: order.total,
    phone: '+254712345678',
    status: 'confirmed',
    verifiedAt: new Date(),
    checkoutRequestId: `ws_${orderId}`,
    ...set,
  } as never);
  await Order.updateOne({ id: orderId }, { $set: { paymentMethod: 'mpesa', paymentStatus: 'paid' } });
  return payment;
}
