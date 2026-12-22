/**
 * npm run simulate:delivery            sends Kevin from the shop to the customer, so live tracking can be watched
 * npm run simulate:delivery -- <order>  uses an order that is already with a rider
 *
 * Development and staging only. Every position is marked simulated and the app labels it "Live · simulated".
 * It goes through the running API, exactly as the rider app does.
 */
import { randomUUID } from 'node:crypto';
import type { RiderJob } from '@kiosk/shared';
import { loadEnv } from '../src/env';

const env = loadEnv(process.env);
if (env.KIOSK_ENV === 'production') {
  console.error('Simulated deliveries are not allowed in production.');
  process.exit(1);
}
const origin = process.env.API_URL ?? `http://localhost:${env.PORT}`;
const seconds = Number(process.env.SECONDS ?? 60);

async function call<T>(token: string | null, method: string, path: string, body?: object): Promise<T> {
  const res = await fetch(origin + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = (await res.json()) as T & { error?: { message: string } };
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error?.message ?? res.status}`);
  return data;
}
async function signIn(phone: string, role: string): Promise<string> {
  await call(null, 'POST', '/v1/auth/otp', { phone });
  const { token } = await call<{ token: string }>(null, 'POST', '/v1/auth/verify', { phone, code: '246810' });
  await call(token, 'POST', '/v1/me/role', { role });
  return token;
}
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const kevin = await signIn('0798551220', 'rider');
let { active } = await call<{ active: RiderJob | null }>(kevin, 'GET', '/v1/rider/jobs');
if (!active) {
  const [amina, hassan] = await Promise.all([
    signIn('0712345678', 'customer'),
    signIn('0722000002', 'business'),
  ]);
  const { businesses } = await call<{ businesses: { id: string; name: string }[] }>(
    amina,
    'GET',
    '/v1/catalog/businesses?near=Nyali',
  );
  const shop = businesses.find((b) => b.name.startsWith('Swahili Bites'))!;
  const [{ products }, { addresses }] = await Promise.all([
    call<{ products: { id: string; name: string }[] }>(
      amina,
      'GET',
      `/v1/catalog/businesses/${shop.id}/products`,
    ),
    call<{ addresses: { id: string }[] }>(amina, 'GET', '/v1/customer/addresses'),
  ]);
  const order = await call<{ id: string; number: string; deliveryPin: string }>(
    amina,
    'POST',
    '/v1/customer/orders',
    {
      clientKey: randomUUID(),
      businessId: shop.id,
      items: [{ productId: products.find((p) => p.name.startsWith('Beef Samosa'))!.id, qty: 3 }],
      fulfilment: 'delivery',
      addressId: addresses[0]!.id,
      paymentMethod: 'cash',
    },
  );
  const move = (body: object) => call(hassan, 'POST', `/v1/business/orders/${order.id}/status`, body);
  await move({ status: 'accepted' });
  await move({ status: 'preparing' });
  await move({ status: 'ready', deliveryMode: 'kiosk_rider' });
  await call(kevin, 'POST', '/v1/rider/status', { status: 'online' });
  const { offers } = await call<{ offers: RiderJob[] }>(kevin, 'GET', '/v1/rider/jobs');
  const job = offers.find((o) => o.drops.some((d) => d.orderId === order.id));
  if (!job) throw new Error('The job wasn’t offered to Kevin. Is he already busy, or holding too much cash?');
  active = await call<RiderJob>(kevin, 'POST', `/v1/rider/jobs/${job.id}/accept`);
  console.log(`Order ${order.number} is with Kevin. Delivery PIN ${order.deliveryPin}.`);
}

const STEP = 3500;
const send = (at: { lng: number; lat: number }) =>
  call(kevin, 'POST', '/v1/rider/location', { ...at, simulated: true });
async function drive(from: { lng: number; lat: number }, to: { lng: number; lat: number }, ms: number) {
  const steps = Math.max(2, Math.round(ms / STEP));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    // A slight bend, so it doesn't look like a ruler.
    const bend = Math.sin(t * Math.PI) * 0.003;
    await send({ lng: from.lng + (to.lng - from.lng) * t + bend, lat: from.lat + (to.lat - from.lat) * t });
    await wait(STEP);
  }
}
const { pickup } = active;
if (active.status === 'accepted') {
  console.log(`Heading to ${pickup.name}…`);
  await drive({ lng: pickup.at.lng - 0.012, lat: pickup.at.lat - 0.008 }, pickup.at, (seconds * 1000) / 3);
  active = await call<RiderJob>(kevin, 'POST', `/v1/rider/jobs/${active.id}/pickup`);
}
const drop = active.drops.find((d) => d.status === 'waiting');
if (drop) {
  console.log(`On the way to ${drop.estate}…`);
  await drive(pickup.at, drop.at, seconds * 1000);
  console.log(`Arrived for order ${drop.number}. Finish it in the rider app with the customer’s PIN.`);
}
