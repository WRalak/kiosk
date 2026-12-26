/**
 * npm run measure -w @kiosk/backend
 *
 * How fast the busiest customer requests are, and how much data they send, with a full city's worth of made-up
 * shops. Uses a database of its own (named with "_measure") and never touches another one.
 */
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { FIRST_CATEGORIES, ESTATE_CENTRES, MOMBASA_ESTATES } from '@kiosk/shared-types';
import { createApp, createDeps } from '../src/app';
import { connectDb, disconnectDb, migrateDb } from '../src/db';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';
import { Business, Product } from '../src/models/marketplace';
import { clearDatabase, seed } from '../src/seed';
import { createDatabase } from './postgres';

const SHOPS = 500;
const PER_SHOP = 30;
const BIG_SHOP = 400;
const TIMES = 40;

const env = loadEnv({ ...process.env, LOG_LEVEL: 'silent' });
if (env.KIOSK_ENV !== 'development') throw new Error('Only for development.');
const uri = new URL(env.DATABASE_URL);
uri.pathname = `${uri.pathname}_measure`;
await createDatabase(uri.toString());
await migrateDb(uri.toString());
const MAINS = FIRST_CATEGORIES.filter((c) => !c.parent && !c.restricted).map((c) => c.key);
await connectDb(uri.toString());
const deps = createDeps(env, createLogger(env));

if ((await Business.count()) < SHOPS) {
  await clearDatabase();
  await seed(deps.vault);
  const words = ['Unga', 'Milk', 'Bread', 'Rice', 'Sugar', 'Chicken', 'Soap', 'Tea', 'Juice', 'Beans'];
  const shops = Array.from({ length: SHOPS }, (_, i) => {
    const estate = MOMBASA_ESTATES[i % MOMBASA_ESTATES.length]!;
    const centre = ESTATE_CENTRES[estate];
    return {
      name: `Test Shop ${i}`,
      category: MAINS[i % MAINS.length]!,
      estate,
      landmark: 'Near the stage',
      location: {
        type: 'Point' as const,
        coordinates: [centre[0] + (i % 17) / 2000, centre[1] + (i % 13) / 2000],
      },
      opensAt: '00:00',
      closesAt: '00:00',
      open: true,
      deliveryModes: ['kiosk_rider' as const],
      till: '5123456',
      kraPin: 'A123456789B',
      status: 'active' as const,
      rating: 3 + (i % 20) / 10,
      ratingCount: i,
    };
  });
  const saved = await Business.create(shops);
  for (const [at, shop] of saved.entries())
    await Product.create(
      Array.from({ length: at === 0 ? BIG_SHOP : PER_SHOP }, (_, i) => ({
        businessId: shop.id,
        name: `${words[i % words.length]} ${at}-${i}`,
        description: 'A plain description of an ordinary product, about as long as most shops write.',
        section: `Section ${i % 8}`,
        price: 50 + i,
        stock: 20,
      })),
    );
}

const big = (await Business.findOne({ name: 'Test Shop 0' }).orFail()).id;
const server = createServer(createApp(deps)).listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const near = 'near=39.7165,-4.0219';
const paths: [string, string][] = [
  ['Home: nearest shops', `/v1/catalog/businesses?${near}&sort=nearest`],
  ['Home: best rated', `/v1/catalog/businesses?${near}&sort=rating`],
  ['Home: offers', `/v1/catalog/businesses?${near}&offers=true`],
  ['Categories', '/v1/catalog/categories'],
  ['Search shops and what they sell', `/v1/catalog/businesses?${near}&q=milk`],
  ['Search products', '/v1/catalog/products?q=milk'],
  ['One shop', `/v1/catalog/businesses/${big}?${near}`],
  [`Menu with ${BIG_SHOP} products`, `/v1/catalog/businesses/${big}/products`],
];
const ms = (n: number) => `${n.toFixed(0)} ms`.padStart(8);
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`.padStart(10);
console.log(`${uri.pathname.slice(1)}: ${await Business.count()} shops, ${await Product.count()} products`);
console.log(`${'Request'.padEnd(34)}  middle     95%       sent    if zipped`);
for (const [label, path] of paths) {
  // Each request is its own device, so the per-device limit isn't what gets measured.
  const get = () =>
    fetch(base + path, { headers: { 'X-Device-Id': crypto.randomUUID(), 'Accept-Encoding': 'gzip' } });
  const took: number[] = [];
  let body = Buffer.alloc(0);
  let zipped = false;
  for (let i = 0; i < TIMES + 5; i++) {
    const from = performance.now();
    const res = await get();
    body = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new Error(`${path} answered ${res.status}: ${body.toString().slice(0, 200)}`);
    zipped = res.headers.get('content-encoding') === 'gzip';
    // The first few warm things up.
    if (i >= 5) took.push(performance.now() - from);
  }
  took.sort((a, b) => a - b);
  const at = (part: number) => took[Math.floor(took.length * part)]!;
  const small = gzipSync(body).length;
  console.log(
    `${label.padEnd(32)}${ms(at(0.5))}${ms(at(0.95))} ${kb(zipped ? small : body.length)} ${kb(small)}`,
  );
}
server.close();
await disconnectDb();
process.exit();
