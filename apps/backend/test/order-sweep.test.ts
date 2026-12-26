import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { Address } from '../src/models/commerce';
import { ConfigVersion } from '../src/models/finance';
import { Business, Order, Product } from '../src/models/marketplace';
import { Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { closeUnanswered, tellMissed } from '../src/services/order-sweep';
import { settled, signIn, testDeps, type Client, type TestDeps } from './helpers';

let deps: TestDeps;
let app: ReturnType<typeof createApp>;
let amina: Client;
const push = vi.fn(async () => 'sent' as const);
beforeEach(async () => {
  push.mockClear();
  deps = { ...testDeps(), push };
  app = createApp(deps);
  await seed(deps.vault);
  await Business.updateMany({}, { $set: { opensAt: '00:00', closesAt: '23:59', week: [] } });
  amina = await signIn(app, '0712345678');
});

const place = async (extra: object = {}) => {
  const business = await Business.findOne({ name: /Swahili/ }).orFail();
  const res = await amina
    .call('post', '/v1/customer/orders', {
      clientKey: randomUUID(),
      businessId: business.id,
      items: [{ productId: (await Product.findOne({ name: 'Beef Biryani' }).orFail()).id, qty: 1 }],
      fulfilment: 'delivery',
      addressId: (await Address.findOne().orFail()).id,
      paymentMethod: 'cash',
      ...extra,
    })
    .expect(201);
  await settled();
  return res.body.id as string;
};
const age = (id: string, minutes: number, set: object = {}) =>
  Order.updateOne({ id: id }, { $set: { ...set, updatedAt: new Date(Date.now() - minutes * 60_000) } });
const texts = () => deps.sent.map((s) => s.message).filter((m) => /order/i.test(m));

describe('news that was never sent', () => {
  it('reaches the shop and the customer after a restart, once', async () => {
    const id = await place();
    expect(texts()).toHaveLength(1);
    expect(await tellMissed(deps)).toBe(0);

    // The shop's news was lost.
    deps.sent.length = 0;
    await age(id, 5, { told: [] });
    expect(await tellMissed(deps)).toBe(1);
    await settled();
    expect(texts()).toEqual([expect.stringMatching(/New order/)]);
    await age(id, 5);
    expect(await tellMissed(deps)).toBe(0);

    // The customer's news was lost.
    deps.sent.length = 0;
    await age(id, 5, { status: 'cancelled', closeReason: 'Closed early' });
    expect(await tellMissed(deps)).toBe(1);
    await settled();
    expect(texts()).toEqual([expect.stringMatching(/cancelled. Closed early/)]);
    await age(id, 5);
    expect(await tellMissed(deps)).toBe(0);
  });

  it('leaves alone what is too fresh, too old, or not paid yet', async () => {
    const id = await place();
    await age(id, 1, { told: [] });
    expect(await tellMissed(deps)).toBe(0);
    await age(id, 61);
    expect(await tellMissed(deps)).toBe(0);
    await age(id, 5, { paymentMethod: 'mpesa' });
    expect(await tellMissed(deps)).toBe(0);
  });
});

describe('an order the shop never answers', () => {
  const allow = (acceptMinutes: number) =>
    ConfigVersion.create({
      key: 'checkout',
      value: { acceptMinutes },
      effectiveFrom: new Date(0),
      by: 'test',
    });

  it('waits for staff unless they have set a time', async () => {
    await age(await place(), 600);
    expect(await closeUnanswered(deps)).toBe(0);
  });

  it('is cancelled after that time, with the stock back and a refund to approve', async () => {
    await Business.updateMany({}, { $set: { takesScheduled: true } });
    const stock = async () => (await Product.findOne({ name: 'Beef Biryani' }).orFail()).stock;
    const before = await stock();
    const id = await place();
    const later = await place({ scheduledFor: new Date(Date.now() + 3 * 3_600_000).toISOString() });
    await allow(20);
    await age(id, 19, { paymentMethod: 'mpesa', paymentStatus: 'paid' });
    await age(later, 60);
    expect(await closeUnanswered(deps)).toBe(0);
    await age(id, 21);
    expect(await closeUnanswered(deps)).toBe(1);
    const order = await Order.findById(id).orFail();
    expect(order).toMatchObject({ status: 'cancelled', closeReason: 'The shop didn’t answer in time' });
    expect(await Refund.findOne({ orderId: id }).orFail()).toMatchObject({
      status: 'requested',
      amount: order.total,
    });
    expect(await stock()).toBe(before - 1);
  });
});
