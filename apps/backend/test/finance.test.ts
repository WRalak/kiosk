import { AdminUser } from '../src/models/admin';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocOf } from '../src/database/model';
import { sql } from 'drizzle-orm';
import { newId, rows, transaction, type Tx } from '../src/db';
import { createApp, type Deps } from '../src/app';
import { Address, Promotion } from '../src/models/commerce';
import { Job } from '../src/models/delivery';
import {
  CommissionRule,
  ConfigVersion,
  CreditMove,
  LedgerEntry,
  Payout,
  PointLot,
  Referral,
} from '../src/models/finance';
import { Account } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { Refund } from '../src/models/payments';
import { seed } from '../src/seed';
import { addCommissionRule, commissionFor, configAt, saveConfig } from '../src/services/config';
import { businessStatement } from '../src/services/finance';
import { choosePlan, decideCampaign, renewSubscriptions, settleCampaigns } from '../src/services/growth';
import { balance, post, reverse, trialBalance } from '../src/services/ledger';
import { PayRefused, type Mpesa, type PayRequest } from '../src/services/mpesa';
import { completeOrder } from '../src/services/orders';
import {
  approve,
  cancelPayout,
  handleResult,
  prepareBatch,
  refundPayout,
  requestPayout,
  settle,
} from '../src/services/payouts';
import { Fault } from '../src/models/ops';
import { expirePoints } from '../src/services/rewards';
import { runMoneyJobs } from '../src/services/schedule';
import { approveRefund, split } from '../src/services/settle';
import { signIn, testDeps, type Client } from './helpers';

let deps: Deps;
let app: ReturnType<typeof createApp>;
let amina: Client;
let shop: DocOf<typeof Business>;
let kevin: DocOf<typeof Rider>;
let addressId: string;
const ids: Record<string, string> = {};
const now = () => new Date();
const tx = <T>(work: (session: Tx) => Promise<T>) => transaction(work);
const save = (key: Parameters<typeof saveConfig>[0], value: object, from = now()) =>
  tx((s) => saveConfig(key, value, from, 'finance@kiosk.co.ke', undefined, s));
const staff = { id: '', email: 'finance@kiosk.co.ke' };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00Z') });
  deps = testDeps();
  app = createApp(deps);
  await seed(deps.vault);
  staff.id = (await AdminUser.findOne({ email: staff.email }).orFail()).id;
  for (const p of await Product.find()) ids[p.name] = p.id;
  shop = await Business.findOne({ name: /Swahili/ }).orFail();
  kevin = await Rider.findOne({ plate: 'KMFA 123B' }).orFail();
  addressId = (await Address.findOne().orFail()).id;
  amina = await signIn(app, '0712345678');
});
// Whatever a test did, the book must balance and never hide a fraction.
afterEach(async () => {
  vi.useRealTimers();
  const book = await trialBalance();
  expect(book.balanced).toBe(true);
  const clearing = await balance('order_clearing');
  expect(clearing).toBe(0);
});

const place = async (extra: object = {}, who = amina) => {
  const res = await who.call('post', '/v1/customer/orders', {
    clientKey: randomUUID(),
    businessId: shop.id,
    items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
    fulfilment: 'delivery',
    addressId,
    paymentMethod: 'cash',
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return Order.findById(res.body.id).orFail();
};
/** Delivers an order through the same code every real delivery ends in. */
const deliver = async (
  order: { id: string },
  how: 'kiosk_rider' | 'own_staff' | 'pickup' = 'kiosk_rider',
) => {
  await Order.updateOne(
    { id: order.id },
    {
      $set: { status: 'on_the_way', deliveryMode: how, ...(how === 'kiosk_rider' && { riderId: kevin.id }) },
    },
  );
  return tx((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
};
const pay = async (order: { id: string }) => {
  await amina.call('post', '/v1/payments/start', { orderId: order.id }).expect(200);
  await amina.call('post', `/v1/payments/${order.id}/simulate`, { outcome: 'paid' }).expect(200);
};
const owed = (businessId = shop.id) => balance('business_payable', { businessId });
const approveIt = (id: string | string, d = deps) => approve(d, id, 'boss@kiosk.co.ke', async () => {});

describe('commission', () => {
  const rate = async (category: string, id = newId()) => (await commissionFor({ id, category })).pct;

  it('uses the launch rate of each category', async () => {
    expect(await rate('restaurants')).toBe(10);
    expect(await rate('groceries')).toBe(5);
    expect(await rate('butchery')).toBe(7);
    expect(await rate('bakery')).toBe(7);
    expect(await rate('pharmacy')).toBe(5);
    expect(await rate('fashion')).toBe(8);
    expect(await rate('beauty')).toBe(8);
    expect(await rate('pets')).toBe(5);
  });

  it('prefers a business, then its category, then everyone, and lets promotional rates run out', async () => {
    const add = (r: object) =>
      tx((s) =>
        addCommissionRule({ pct: 0, kind: 'standard', effectiveFrom: now(), ...r }, 'me@kiosk.co.ke', s),
      );
    await add({ pct: 6 });
    expect(await rate('groceries')).toBe(6);
    expect(await rate('restaurants')).toBe(10);
    await add({ category: 'restaurants', pct: 9 });
    expect(await rate('restaurants', shop.id)).toBe(9);
    await add({ businessId: shop.id, pct: 7.5 });
    expect(await rate('restaurants', shop.id)).toBe(7.5);
    const ends = new Date(Date.now() + 86_400_000);
    await add({ businessId: shop.id, pct: 0, kind: 'promotional', effectiveTo: ends });
    expect(await rate('restaurants', shop.id)).toBe(0);
    vi.setSystemTime(ends);
    expect(await rate('restaurants', shop.id)).toBe(7.5);
  });

  it('can’t be backdated, edited or deleted, and never changes an order already placed', async () => {
    const order = await place();
    const add = (r: object) =>
      tx((s) => addCommissionRule({ pct: 50, kind: 'standard', effectiveFrom: now(), ...r }, 'me', s));
    await expect(add({ effectiveFrom: new Date(Date.now() - 3_600_000) })).rejects.toThrow('not in the past');
    await expect(add({ kind: 'promotional' })).rejects.toThrow('end date');
    const rule = await add({ category: 'restaurants' });
    await deliver(order);
    expect(await balance('commission_revenue')).toBe(60);
    await expect(CommissionRule.updateOne({ id: rule.id }, { $set: { pct: 1 } })).rejects.toThrow(
      'can’t be changed',
    );
    await expect(CommissionRule.deleteMany({})).rejects.toThrow('can’t be changed');
  });

  it('matches the example: 10,000 sales, 500 discount, 5% leaves 9,025', async () => {
    const o = split({
      subtotal: 10_000,
      deliveryFee: 0,
      serviceFee: 20,
      commission: 475,
      promotions: [{ amount: 500, funder: 'business' }],
    } as never);
    expect(o).toMatchObject({ commissionable: 9500, commission: 475, businessNet: 9025 });
  });
});

describe('settings', () => {
  it('start when they say, keep every version, and refuse nonsense', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    await save('serviceFee', { bands: [{ upTo: null, fee: 25 }] }, tomorrow);
    expect((await place()).serviceFee).toBe(15);
    vi.setSystemTime(tomorrow);
    await amina.renew();
    await amina.call('get', '/v1/me').expect(200);
    expect((await place()).serviceFee).toBe(25);
    await expect(save('serviceFee', { bands: [] })).rejects.toThrow();
    await expect(save('delivery', { surprise: 1 })).rejects.toThrow();
    await expect(save('checkout', {}, new Date(0))).rejects.toThrow('not in the past');
    expect(await ConfigVersion.count()).toBe(1);
    await expect(ConfigVersion.updateMany({}, { $set: { value: {} } })).rejects.toThrow();
  });
});

describe('checkout', () => {
  it('shows the example: 800 + 100 + 15 − 50 = 865', async () => {
    await save('delivery', { bands: [{ upToKm: 100, fee: 100 }] });
    await Product.updateOne({ id: ids['Beef Samosa ×3'] }, { $set: { price: 200 } });
    const { body } = await amina.call('post', '/v1/customer/orders/quote', {
      businessId: shop.id,
      items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
      fulfilment: 'delivery',
      addressId,
      code: 'KARIBU',
    });
    expect(body).toMatchObject({ subtotal: 800, deliveryFee: 100, serviceFee: 15, discount: 50, total: 865 });
  });

  it('enforces code limits: most off, uses in total and uses per person', async () => {
    const code = await Promotion.create({
      name: 'Half off',
      code: 'HALF',
      type: 'percent',
      value: 50,
      maxDiscount: 120,
      perCustomer: 1,
      maxUses: 5,
      startsAt: new Date(0),
      endsAt: new Date('2030-01-01'),
    });
    expect((await place({ code: 'HALF' })).discount).toBe(120);
    const again = await amina.call('post', '/v1/customer/orders/quote', {
      businessId: shop.id,
      items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
      fulfilment: 'delivery',
      addressId,
      code: 'HALF',
    });
    expect(again.body.error.message).toContain('already used');
    await Promotion.updateOne({ id: code.id }, { $set: { redemptions: 5 }, $unset: { perCustomer: 1 } });
    const gone = await amina.call('post', '/v1/customer/orders/quote', {
      businessId: shop.id,
      items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
      fulfilment: 'delivery',
      addressId,
      code: 'HALF',
    });
    expect(gone.body.error.message).toContain('used up');
  });

  it('can turn cash off, cap it, and stop it after failed deliveries', async () => {
    const attempt = () =>
      amina.call('post', '/v1/customer/orders', {
        clientKey: randomUUID(),
        businessId: shop.id,
        items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
        fulfilment: 'delivery',
        addressId,
        paymentMethod: 'cash',
      });
    await save('checkout', { cashOnDelivery: false });
    expect((await attempt()).body.error.code).toBe('NO_CASH');
    await save('checkout', { cashMaxOrder: 300 });
    expect((await attempt()).body.error.code).toBe('NO_CASH');
    await save('checkout', { cashBlockAfterFails: 1 });
    const order = await place();
    await Order.updateOne({ id: order.id }, { $set: { status: 'cancelled', failReason: 'refused' } });
    expect((await attempt()).body.error.message).toContain('Earlier cash deliveries failed');
  });
});

describe('sharing out a delivered order', () => {
  it('books cash taken by a KIOSK rider', async () => {
    const order = await deliver(await place());
    // 600 items, 110 delivery, 15 service, 10% commission
    expect(order.total).toBe(725);
    expect(await owed()).toBe(540);
    expect(await balance('commission_revenue')).toBe(60);
    expect(await balance('delivery_revenue')).toBe(110);
    expect(await balance('service_fee_revenue')).toBe(15);
    expect(await balance('rider_cash', { riderId: kevin.id })).toBe(725);
    expect((await Rider.findById(kevin.id).orFail()).cashInHand).toBe(725);
  });

  it('books M-Pesa only once Safaricom confirms, and holds it for the customer until delivery', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    expect(await LedgerEntry.count()).toBe(0);
    await pay(order);
    expect(await balance('customer_deposits')).toBe(725);
    expect(await owed()).toBe(0);
    await deliver(order);
    expect(await balance('customer_deposits')).toBe(0);
    expect(await balance('mpesa')).toBe(725);
    expect(await balance('rider_cash')).toBe(0);
  });

  it('charges KIOSK for its own codes and the business for its own offers', async () => {
    await Promotion.create({
      businessId: shop.id,
      name: '20% off samosas',
      type: 'percent',
      value: 20,
      productIds: [ids['Beef Samosa ×3']!],
      startsAt: new Date(0),
      endsAt: new Date('2030-01-01'),
    });
    const order = await deliver(await place({ code: 'KARIBU' }));
    expect(order.total).toBe(600 - 120 - 50 + 110 + 15);
    expect(await balance('promotion_cost')).toBe(50);
    expect(await balance('commission_revenue')).toBe(48);
    expect(await owed()).toBe(480 - 48);
  });

  it('gives own-staff delivery to the business, less cash it already took', async () => {
    await deliver(await place(), 'own_staff');
    expect(await balance('delivery_revenue')).toBe(0);
    // Earned 540 + 110, but its staff hold the customer's 725.
    expect(await owed()).toBe(650 - 725);
    const s = await businessStatement(shop.id, new Date(0));
    expect(s).toMatchObject({
      productSales: 600,
      commission: 60,
      deliveryKept: 110,
      cashKept: 725,
      net: -75,
    });
  });

  it('can’t be booked twice, even at the same moment', async () => {
    const order = await place();
    await Order.updateOne(
      { id: order.id },
      { $set: { status: 'on_the_way', deliveryMode: 'kiosk_rider', riderId: kevin.id } },
    );
    const finish = () => tx((s) => completeOrder({ id: order.id }, ['on_the_way'], 'test', s));
    const both = await Promise.allSettled([finish(), finish()]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await owed()).toBe(540);
  });

  it('keeps many deliveries at once consistent', async () => {
    const orders = [];
    for (let i = 0; i < 6; i++) orders.push(await place());
    await Promise.all(orders.map((o) => deliver(o)));
    expect(await owed()).toBe(540 * 6);
    expect((await Rider.findById(kevin.id).orFail()).cashInHand).toBe(725 * 6);
    expect(await balance('rider_cash')).toBe(725 * 6);
  });

  it('adds nothing to the books for an order that was never delivered', async () => {
    const order = await place();
    await amina.call('post', `/v1/customer/orders/${order.id}/cancel`).expect(200);
    expect(await LedgerEntry.count()).toBe(0);
  });
});

describe('the ledger', () => {
  it('refuses fractions, edits, deletes and repeats, and corrects by reversing once', async () => {
    const row = {
      key: 'x',
      type: 'operating_expense' as const,
      debit: 'operating_expense' as const,
      credit: 'owner_funds' as const,
      amount: 100,
      reference: 'SMS',
    };
    await expect(tx((s) => post([{ ...row, amount: 1.5 }], 'me', s))).rejects.toThrow('whole shillings');
    await expect(tx((s) => post([{ ...row, amount: -5 }], 'me', s))).rejects.toThrow();
    await tx((s) => post([row], 'me', s));
    await expect(tx((s) => post([row], 'me', s))).rejects.toThrow('duplicate key');
    const entry = await LedgerEntry.findOne().orFail();
    await expect(LedgerEntry.updateOne({ id: entry.id }, { $set: { amount: 1 } })).rejects.toThrow(
      'can’t be changed',
    );
    await expect(LedgerEntry.deleteOne({ id: entry.id })).rejects.toThrow('can’t be changed');
    // The database says no as well, to anyone.
    await expect(rows(sql`update ledger_entries set amount = 1`)).rejects.toThrow('can only be added to');
    await expect(rows(sql`delete from ledger_entries`)).rejects.toThrow('can only be added to');
    await tx((s) => reverse(entry.id, 'typed twice', 'me', s));
    expect(await balance('operating_expense')).toBe(0);
    await expect(tx((s) => reverse(entry.id, 'again', 'me', s))).rejects.toThrow('already been reversed');
    expect(await LedgerEntry.count()).toBe(2);
  });
});

describe('refunds', () => {
  const ask = async (order: { id: string }, amount: number) => {
    const res = await amina.call('post', '/v1/customer/refunds', {
      orderId: order.id,
      amount,
      reason: 'Two samosas missing',
    });
    return { res, refund: await Refund.findOne({ amount }).sort({ createdAt: -1 }) };
  };
  const decide = (id: string, borneBy: 'business' | 'kiosk', amount?: number) =>
    tx((s) => approveRefund(id, { borneBy, amount }, staff, s));

  it('takes the goods back from the business and gives back the commission on them', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await pay(order);
    await deliver(order);
    const { refund } = await ask(order, 300);
    await decide(refund!.id, 'business');
    expect(await owed()).toBe(540 - 270);
    expect(await balance('commission_revenue')).toBe(30);
    expect(await balance('refunds_payable')).toBe(300);
    await expect(decide(refund!.id, 'business')).rejects.toThrow('Already decided');
    const s = await businessStatement(shop.id, new Date(0));
    expect(s).toMatchObject({ refunds: 300, commissionReturned: 30, net: 270 });
  });

  it('never takes back more commission than was charged, over any number of part refunds', async () => {
    const order = await deliver(await place());
    for (const amount of [130, 131, 132, 207]) {
      const { refund } = await ask(order, amount);
      await decide(refund!.id, 'business');
    }
    expect(await owed()).toBe(0);
    expect(await balance('commission_revenue')).toBe(0);
    // The delivery fee is all that is left; the service fee isn't refundable after delivery.
    expect((await ask(order, 111)).res.status).toBe(409);
    const { refund } = await ask(order, 110);
    await decide(refund!.id, 'business');
    expect(await balance('refund_loss')).toBe(110);
  });

  it('can be KIOSK’s cost, or for less than was asked, never more', async () => {
    const order = await deliver(await place());
    const { refund } = await ask(order, 200);
    await expect(decide(refund!.id, 'kiosk', 201)).rejects.toThrow('more than was asked');
    await decide(refund!.id, 'kiosk', 150);
    expect(await balance('refund_loss')).toBe(150);
    expect(await owed()).toBe(540);
  });

  it('returns a cancelled order’s whole payment from the money held, and pays it once', async () => {
    const order = await place({ paymentMethod: 'mpesa' });
    await pay(order);
    await amina.call('post', `/v1/customer/orders/${order.id}/cancel`).expect(200);
    const refund = await Refund.findOne().orFail();
    await expect(decide(refund.id, 'kiosk', 5)).rejects.toThrow('all of it goes back');
    const payout = await tx(async (s) => {
      await approveRefund(refund.id, { borneBy: 'kiosk' }, staff, s);
      return refundPayout(deps, refund.id, 'me', s);
    });
    expect(await balance('customer_deposits')).toBe(0);
    await approveIt(payout.id);
    expect(await balance('mpesa', { simulated: true })).toBe(-725);
    expect((await Refund.findById(refund.id).orFail()).status).toBe('paid');
    expect((await Order.findById(order.id).orFail()).paymentStatus).toBe('refunded');
    await expect(approveIt(payout.id)).rejects.toThrow('already been sent');
  });

  it('closes when the refund window has passed', async () => {
    const order = await deliver(await place());
    vi.setSystemTime(Date.now() + 8 * 86_400_000);
    await amina.renew();
    expect((await ask(order, 50)).res.body.error.code).toBe('TOO_LATE');
  });
});

describe('payouts', () => {
  const sent: PayRequest[] = [];
  let live: Deps;
  beforeEach(() => {
    sent.length = 0;
    live = {
      ...deps,
      mpesa: {
        push: vi.fn(),
        query: vi.fn(),
        pay: vi.fn(async (r: PayRequest) => {
          sent.push(r);
          return { conversationId: `AG_${sent.length}` };
        }),
      } as unknown as Mpesa,
    };
  });
  const result = (n: number, extra: object = {}) =>
    handleResult(live, {
      Result: {
        ResultCode: 0,
        ConversationID: `AG_${n}`,
        TransactionID: `TLR${n}ABCDEF`,
        ResultParameters: { ResultParameter: [{ Key: 'TransactionAmount', Value: 540 }] },
        ...extra,
      },
    });

  it('pays a business once, however many batches, clicks and callbacks there are', async () => {
    await deliver(await place());
    const [a, b] = await Promise.all([prepareBatch('business', 'ann'), prepareBatch('business', 'ben')]);
    expect(a.length + b.length).toBe(1);
    const payout = [...a, ...b][0]!;
    expect(payout).toMatchObject({ gross: 540, net: 540, channel: 'till', destination: '7710023' });
    expect(await owed()).toBe(0);
    const clicks = await Promise.allSettled([approveIt(payout.id, live), approveIt(payout.id, live)]);
    expect(clicks.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    expect(sent).toEqual([
      expect.objectContaining({ channel: 'till', to: '7710023', amount: 540, requestId: expect.any(String) }),
    ]);
    // Accepted is not paid.
    expect((await Payout.findById(payout.id).orFail()).status).toBe('sending');
    expect(await balance('mpesa')).toBe(0);
    await Promise.all([result(1), result(1)]);
    await result(1);
    expect(await Payout.findById(payout.id).orFail()).toMatchObject({
      status: 'paid',
      mpesaRef: 'TLR1ABCDEF',
    });
    expect(await balance('mpesa')).toBe(-540);
    expect(await balance('payouts_in_transit')).toBe(0);
    expect(await prepareBatch('business', 'ann')).toEqual([]);
  });

  it('keeps a failed payout for another try with a new request, or gives the money back', async () => {
    await deliver(await place());
    const [payout] = await prepareBatch('business', 'ann');
    await approveIt(payout!.id, live);
    await result(1, { ResultCode: 2001, ResultDesc: 'The initiator information is invalid.' });
    expect(await Payout.findById(payout!.id).orFail()).toMatchObject({ status: 'failed', attempts: 1 });
    await approveIt(payout!.id, live);
    expect(sent[0]!.requestId).not.toBe(sent[1]!.requestId);
    await result(2, { ResultCode: 1 });
    await tx((s) => cancelPayout(payout!.id, 'ann', s));
    expect(await owed()).toBe(540);
    await expect(tx((s) => cancelPayout(payout!.id, 'ann', s))).rejects.toThrow('hasn’t been sent');
  });

  it('never resends when Safaricom didn’t answer, or answers with another amount', async () => {
    await deliver(await place());
    const [payout] = await prepareBatch('business', 'ann');
    vi.mocked(live.mpesa!.pay).mockRejectedValueOnce(new Error('timeout'));
    await approveIt(payout!.id, live);
    expect((await Payout.findById(payout!.id).orFail()).status).toBe('unknown');
    await expect(approveIt(payout!.id, live)).rejects.toThrow('already been sent');
    await expect(tx((s) => cancelPayout(payout!.id, 'ann', s))).rejects.toThrow();
  });

  it('never calls a payout paid without a receipt, and flags a success for one that isn’t being sent', async () => {
    await deliver(await place());
    const [payout] = await prepareBatch('business', 'ann');
    await approveIt(payout!.id, live);
    await result(1, { TransactionID: undefined });
    expect((await Payout.findById(payout!.id).orFail()).status).toBe('unknown');
    await settle(live, payout!.id, { ok: false, reason: 'Not on the statement' });
    await result(1);
    expect((await Payout.findById(payout!.id).orFail()).status).toBe('failed');
    expect(await Fault.count({ kind: 'money' })).toBe(2);
  });

  it('marks a clear refusal as failed', async () => {
    await deliver(await place());
    const [payout] = await prepareBatch('business', 'ann');
    vi.mocked(live.mpesa!.pay).mockRejectedValueOnce(new PayRefused('Bad credential'));
    expect((await approveIt(payout!.id, live)).status).toBe('failed');
  });

  it('can require a second person', async () => {
    await save('settlements', { twoPeople: true });
    await deliver(await place());
    const [payout] = await prepareBatch('business', 'boss@kiosk.co.ke');
    await expect(approveIt(payout!.id)).rejects.toThrow('Someone else');
  });

  it('takes cash a rider still holds off their pay', async () => {
    const earn = (amount: number, key: string) =>
      tx((s) =>
        post(
          [
            {
              key,
              type: 'rider_earning',
              debit: 'rider_cost',
              credit: 'rider_payable',
              amount,
              riderId: kevin.id,
              reference: 'test',
            },
          ],
          'test',
          s,
        ),
      );
    await deliver(await place());
    await earn(500, 'a');
    await expect(requestPayout(kevin.id, '254798551220')).rejects.toThrow('less than');
    await earn(1000, 'b');
    const payout = await requestPayout(kevin.id, '254798551220');
    expect(payout).toMatchObject({ gross: 1500, deductions: 725, net: 775, channel: 'b2c' });
    expect((await Rider.findById(kevin.id).orFail()).cashInHand).toBe(0);
    expect(await balance('rider_cash')).toBe(0);
    expect(await balance('rider_payable')).toBe(0);
    await expect(requestPayout(kevin.id, '254798551220')).rejects.toThrow('already on its way');
  });

  it('are prepared on schedule, once, and never sent by themselves', async () => {
    await deliver(await place());
    vi.setSystemTime(new Date('2026-12-28T05:59:00Z')); // Monday 08:59 in Kenya
    await runMoneyJobs(live);
    expect(await Payout.count({ payeeType: 'business' })).toBe(0);
    vi.setSystemTime(new Date('2026-12-28T06:00:00Z'));
    await Promise.all([runMoneyJobs(live), runMoneyJobs(live)]);
    expect(await Payout.find()).toMatchObject([{ status: 'waiting', net: 540 }]);
    expect(sent).toEqual([]);
  });
});

describe('referrals', () => {
  const invite = async (phone = '0700000001') => {
    const { body } = await amina.call('get', '/v1/customer/rewards').expect(200);
    const friend = await signIn(app, phone, 'Fatuma Ali');
    const used = await friend.call('post', '/v1/customer/rewards/referral', { code: body.referral.code });
    return { friend, used, code: body.referral.code as string };
  };
  const orderFor = async (friend: Client) => {
    const address = await friend.call('post', '/v1/customer/addresses', {
      label: 'Home',
      estate: 'Bamburi',
      landmark: 'Near the mosque',
      building: 'House 2',
    });
    return place({ addressId: address.body.id }, friend);
  };
  const credit = async (phone: string) => (await Account.findOne({ phone }).orFail()).credit;

  it('gives both people credit after the friend’s first delivered order, once', async () => {
    const { friend, used } = await invite();
    expect(used.status).toBe(200);
    const order = await orderFor(friend);
    expect(await credit('254712345678')).toBe(0);
    await deliver(order);
    expect(await credit('254712345678')).toBe(50);
    expect(await credit('254700000001')).toBe(50);
    await deliver(await orderFor(friend));
    expect(await credit('254712345678')).toBe(50);
    expect(await balance('referral_cost')).toBe(100);
    expect(await balance('customer_credit')).toBe(100);
  });

  it('refuses your own code, a second code, and people who have ordered', async () => {
    const { body } = await amina.call('get', '/v1/customer/rewards');
    const own = await amina.call('post', '/v1/customer/rewards/referral', { code: body.referral.code });
    expect(own.body.error.code).toBe('OWN_REFERRAL');
    const { friend, code } = await invite();
    const twice = await friend.call('post', '/v1/customer/rewards/referral', { code });
    expect(twice.body.error.code).toBe('ALREADY_REFERRED');
    const old = await signIn(app, '0700000002', 'Brian Mwangi');
    await orderFor(old);
    const late = await old.call('post', '/v1/customer/rewards/referral', { code });
    expect(late.body.error.code).toBe('NOT_NEW');
  });

  it('can’t be earned again by deleting the account', async () => {
    const { friend, code } = await invite();
    await friend.call('delete', '/v1/me', { confirmPhone: '0700000001' }).expect(200);
    const again = await signIn(app, '0700000001', 'Fatuma Again');
    const used = await again.call('post', '/v1/customer/rewards/referral', { code });
    expect(used.body.error.code).toBe('ALREADY_REFERRED');
  });

  it('holds a pair that paid from one phone for a person to look at', async () => {
    const { friend } = await invite();
    const order = await orderFor(friend);
    await Order.updateOne({ id: order.id }, { $set: { paymentMethod: 'mpesa' } });
    await friend.call('post', '/v1/payments/start', { orderId: order.id, phone: '0712345678' }).expect(200);
    await friend.call('post', `/v1/payments/${order.id}/simulate`, { outcome: 'paid' }).expect(200);
    await deliver(order);
    expect(await Referral.findOne()).toMatchObject({
      status: 'held',
      reason: expect.stringContaining('same'),
    });
    expect(await credit('254712345678')).toBe(0);
  });

  it('spends credit on an order, and gives it back if the order is cancelled', async () => {
    const { friend } = await invite();
    await deliver(await orderFor(friend));
    const order = await place({ useCredit: true });
    expect(order).toMatchObject({ credit: 50, total: 675 });
    expect(await credit('254712345678')).toBe(0);
    await amina.call('post', `/v1/customer/orders/${order.id}/cancel`).expect(200);
    expect(await credit('254712345678')).toBe(50);
    const second = await place({ useCredit: true });
    await deliver(second);
    expect(await balance('customer_credit')).toBe(50);
    // The business is paid in full whoever paid the customer's bill.
    expect(await owed()).toBe(540 * 2);
    expect(await CreditMove.count()).toBe(5);
  });

  it('can’t spend the same credit on two orders at once', async () => {
    const { friend } = await invite();
    await deliver(await orderFor(friend));
    const attempt = () =>
      amina.call('post', '/v1/customer/orders', {
        clientKey: randomUUID(),
        businessId: shop.id,
        items: [{ productId: ids['Beef Samosa ×3'], qty: 4 }],
        fulfilment: 'delivery',
        addressId,
        paymentMethod: 'cash',
        useCredit: true,
        expectedTotal: 675,
      });
    const both = await Promise.all([attempt(), attempt()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await credit('254712345678')).toBe(0);
  });
});

describe('loyalty', () => {
  const points = async () => (await amina.call('get', '/v1/customer/rewards').expect(200)).body;
  const redeem = (n: number) => amina.call('post', '/v1/customer/rewards/redeem', { points: n });

  it('earns on delivery, redeems into credit, and never becomes cash', async () => {
    await save('loyalty', { minimumRedeem: 5 });
    await deliver(await place());
    expect((await points()).points.balance).toBe(6);
    expect((await redeem(4)).body.error.code).toBe('TOO_FEW');
    expect((await redeem(7)).body.error.code).toBe('NOT_ENOUGH');
    const both = await Promise.all([redeem(5), redeem(5)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await points()).toMatchObject({ credit: 5, points: { balance: 1 } });
    expect(await balance('loyalty_cost')).toBe(5);
  });

  it('expires, and goes back when an order is refunded', async () => {
    const order = await deliver(await place());
    await amina.call('post', '/v1/customer/refunds', {
      orderId: order.id,
      amount: 300,
      reason: 'Half missing',
    });
    const refund = await Refund.findOne().orFail();
    await tx((s) => approveRefund(refund.id, { borneBy: 'business' }, staff, s));
    expect((await points()).points.balance).toBe(3);
    vi.setSystemTime(Date.now() + 366 * 86_400_000);
    await expirePoints();
    expect(await PointLot.findOne()).toMatchObject({ remaining: 0 });
  });
});

describe('advertising and plans', () => {
  it('are switched off at launch', async () => {
    expect((await configAt('ads')).on).toBe(false);
    const owner = await signIn(app, '0722000002');
    const grow = await owner.call('get', '/v1/business/grow').expect(200);
    expect(grow.body).toMatchObject({ ads: { on: false }, subscriptions: { on: false, current: 'free' } });
    const ask = await owner.call('post', '/v1/business/campaigns', {
      placement: 'search',
      title: 'Try us',
      startsAt: now().toISOString(),
      days: 2,
    });
    expect(ask.body.error.code).toBe('ADS_OFF');
    await expect(choosePlan(shop.id, 'growth', 'me')).rejects.toThrow('aren’t available');
    const shown = await amina.call('get', '/v1/catalog/ads?placement=search').expect(200);
    expect(shown.body.ads).toEqual([]);
  });

  it('charge campaigns to the balance, count real views once, and return unused days', async () => {
    await save('ads', { on: true });
    await deliver(await place());
    const owner = await signIn(app, '0722000002');
    const { body } = await owner.call('post', '/v1/business/campaigns', {
      placement: 'search',
      title: 'Try us',
      startsAt: now().toISOString(),
      days: 2,
    });
    const id = body.ads.campaigns[0].id as string;
    expect((await amina.call('get', '/v1/catalog/ads?placement=search')).body.ads).toEqual([]);
    await tx((s) => decideCampaign(id, { approve: true }, 'ops', s));
    expect(await owed()).toBe(540 - 300);
    for (let i = 0; i < 3; i++) {
      const { body: seen } = await amina.call('get', '/v1/catalog/ads?placement=search');
      expect(seen.ads).toMatchObject([{ id, title: 'Try us' }]);
    }
    await amina.call('post', `/v1/catalog/ads/${id}/click`).expect(200);
    vi.setSystemTime(Date.now() + 86_400_000);
    await owner.renew();
    const stopped = await owner.call('post', `/v1/business/campaigns/${id}/stop`).expect(200);
    expect(stopped.body.ads.campaigns[0]).toMatchObject({ status: 'stopped', impressions: 1, clicks: 1 });
    expect(await owed()).toBe(540 - 150);
    expect(await balance('ad_revenue')).toBe(150);
    expect(await balance('ads_prepaid')).toBe(0);
    await settleCampaigns();
    expect(await balance('ad_revenue')).toBe(150);
  });

  it('renew a plan from the balance, or drop to Free without debt', async () => {
    await save('subscriptions', { on: true });
    await expect(choosePlan(shop.id, 'growth', 'me')).rejects.toThrow('balance');
    await deliver(await place());
    await choosePlan(shop.id, 'growth', 'me');
    expect(await owed()).toBe(40);
    const month = new Date(Date.now() + 31 * 86_400_000);
    await Promise.all([renewSubscriptions(month), renewSubscriptions(month)]);
    expect(await owed()).toBe(40);
    const owner = await signIn(app, '0722000002');
    expect((await owner.call('get', '/v1/business/grow')).body.subscriptions.current).toBe('free');
  });
});

describe('who can see and change money', () => {
  it('shows a business only its own money, and only to staff who handle sales', async () => {
    await deliver(await place());
    await prepareBatch('business', 'ann');
    const payout = await Payout.findOne().orFail();
    const owner = await signIn(app, '0722000002');
    const seen = await owner.call('get', '/v1/business/finance?period=today').expect(200);
    expect(seen.body).toMatchObject({
      owed: 0,
      onItsWay: 540,
      statement: { orders: 1, productSales: 600, commission: 60, net: 540 },
    });
    const detail = await owner.call('get', `/v1/business/settlements/${payout.id}`).expect(200);
    expect(detail.body).toMatchObject({
      statement: { net: 540 },
      orders: [{ sales: 600, commission: 60, net: 540 }],
    });
    const { body } = await owner.call('get', '/v1/business/finance/statement').expect(200);
    expect(body.csv).toContain('Net earnings,540');

    const other = await signIn(app, '0722000001');
    await other.call('get', `/v1/business/settlements/${payout.id}`).expect(404);
    expect((await other.call('get', '/v1/business/finance')).body.statement.orders).toBe(0);
    const orderManager = await signIn(app, '0701772014');
    await orderManager.call('get', '/v1/business/finance').expect(403);
    await amina.call('get', '/v1/business/finance').expect(403);
    await amina.call('get', '/v1/rider/earnings').expect(403);
  });

  it('gives merchants and riders nowhere to send an amount', async () => {
    const owner = await signIn(app, '0722000002');
    for (const body of [{ commissionPct: 0 }, { status: 'active' }, { till: '1111111' }])
      await owner.call('patch', '/v1/business/me', body).expect(400);
    const rider = await signIn(app, '0798551220');
    await rider.call('post', '/v1/rider/payouts', { amount: 100_000 }).expect(409);
    await rider.call('post', '/v1/rider/cash-in', { amount: 1 }).expect(409);
    expect(await Job.count()).toBe(0);
  });
});
