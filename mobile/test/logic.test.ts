import type { CustomerOrder } from '@kiosk/validation';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { t } from '../src/i18n';
import { api, ApiError, OfflineError, session } from '../src/lib/api';
import {
  addLine,
  emptyBasket,
  itemCount,
  itemsTotal,
  makeLine,
  needsClearing,
  reorder,
  setQty,
  toItems,
  type CatalogProduct,
} from '../src/lib/basket';
import { badge, progress, timeline } from '../src/lib/order';
import { clock, dayName, slotDays, slots } from '../src/lib/time';

const product = (over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id: 'p1',
  businessId: 's1',
  businessName: 'Swahili Bites',
  name: 'Chicken Pilau',
  description: '',
  section: 'Mains',
  price: 450,
  wasPrice: null,
  variants: [
    { label: 'Regular', price: 450 },
    { label: 'Large', price: 600 },
  ],
  addons: [{ label: 'Extra kachumbari', price: 30 }],
  inStock: true,
  prescription: false,
  ageRestricted: false,
  images: [],
  ...over,
});
const shop = { id: 's1', name: 'Swahili Bites', cover: null };
const large = makeLine(product(), { variant: 'Large', addons: ['Extra kachumbari'], qty: 1 });

describe('basket', () => {
  it('merges the same choice and keeps different ones apart', () => {
    let basket = addLine(emptyBasket, shop, large);
    basket = addLine(basket, shop, large);
    basket = addLine(basket, shop, makeLine(product(), { variant: 'Regular', addons: [], qty: 1 }));
    basket = addLine(
      basket,
      shop,
      makeLine(product(), { variant: 'Large', addons: [], note: 'Hot', qty: 1 }),
    );
    expect(basket.lines.map((l) => l.qty)).toEqual([2, 1, 1]);
    expect(itemCount(basket)).toBe(4);
    expect(itemsTotal(basket)).toBe(630 * 2 + 450 + 600);
  });

  it('holds one business at a time', () => {
    const basket = { ...addLine(emptyBasket, shop, large), code: 'KARIBU', instructions: 'Ring twice' };
    const other = { id: 's2', name: 'Other', cover: null };
    expect(needsClearing(basket, 's1')).toBe(false);
    expect(needsClearing(basket, 's2')).toBe(true);
    expect(needsClearing(emptyBasket, 's2')).toBe(false);
    expect(addLine(basket, other, large)).toMatchObject({ shop: other, code: '', instructions: '' });
  });

  it('gets a new checkout key whenever it changes, and empties at zero', () => {
    const basket = { ...addLine(emptyBasket, shop, large), clientKey: 'k' };
    expect(addLine(basket, shop, large).clientKey).toBeNull();
    expect(setQty(basket, large.key, 3)).toMatchObject({ clientKey: null, lines: [{ qty: 3 }] });
    expect(setQty(basket, large.key, 500).lines[0]!.qty).toBe(99);
    expect(setQty(basket, large.key, 0)).toEqual(emptyBasket);
  });

  it('never sends a price', () => {
    expect(JSON.stringify(toItems(addLine(emptyBasket, shop, large)))).not.toMatch(/price|total|630/i);
  });

  it('rebuilds a past order at today’s prices, leaving out what has gone', () => {
    const item = { note: null, qty: 2, unitPrice: 1, addons: [] };
    const order = {
      items: [
        { ...item, productId: 'p1', name: 'Chicken Pilau', variant: 'Large' },
        { ...item, productId: 'p1', name: 'Chicken Pilau', variant: 'Huge' },
        { ...item, productId: 'gone', name: 'Old dish', variant: null },
        { ...item, productId: 'p2', name: 'Sold out dish', variant: null },
      ],
    } as unknown as CustomerOrder;
    const { basket, missing } = reorder(
      order,
      [product(), product({ id: 'p2', variants: [], inStock: false })],
      shop,
    );
    expect(basket.lines).toMatchObject([{ variant: 'Large', qty: 2, unitPrice: 600 }]);
    expect(missing).toEqual(['Chicken Pilau', 'Old dish', 'Sold out dish']);
  });
});

describe('time', () => {
  const now = Date.parse('2026-12-22T21:30:00Z'); // 00:30 on the 23rd in Kenya
  it('uses Kenyan time on any phone', () => {
    expect(clock(now)).toBe('00:30');
    expect(dayName('2026-12-22T20:59:00Z', now)).toBe('Yesterday');
    expect(dayName('2026-12-23T21:00:00Z', now)).toBe('Tomorrow');
    expect(dayName('2026-12-26T09:00:00Z', now)).toBe('Sat 26 Dec');
  });
  it('offers only times the business is open and that leave time to prepare', () => {
    expect(slots(0, '07:00', '09:00', now).map(clock)).toEqual(['07:00', '07:30', '08:00', '08:30']);
    const late = slots(0, '18:00', '02:00', now).map(clock);
    expect(late[0]).toBe('01:30');
    expect(late.at(-1)).toBe('23:30');
    const evening = Date.parse('2026-12-22T18:00:00Z');
    expect(slotDays('07:00', '21:00', evening)[0]).toBe(1);
  });
});

describe('order progress', () => {
  const order = (over: object) =>
    ({
      status: 'on_the_way',
      paymentStatus: 'paid',
      deliveryMode: 'kiosk_rider',
      address: {},
      history: ['pending', 'accepted', 'preparing', 'ready', 'picked_up', 'on_the_way'].map((status) => ({
        status,
        at: '2026-12-22T09:00:00.000Z',
      })),
      ...over,
    }) as unknown as CustomerOrder;

  it('has the seven steps in the design', () => {
    const steps = timeline(order({}));
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'done', 'now', 'next']);
    expect(progress(order({ status: 'delivered' }))).toBe(1);
  });
  it('drops the rider steps for own staff and pickup', () => {
    expect(timeline(order({ deliveryMode: 'own_staff' }))).toHaveLength(6);
    const pickup = timeline(order({ deliveryMode: 'pickup', address: null, status: 'ready' }));
    expect(pickup.map((s) => s.label).slice(-2)).toEqual(['track.readyToCollect', 'track.collected']);
  });
  it('labels unpaid and refunded orders', () => {
    expect(badge({ status: 'pending', paymentStatus: 'failed' }).label).toBe('status.unpaid');
    expect(badge({ status: 'cancelled', paymentStatus: 'refunded' }).label).toBe('status.refunded');
  });
});

describe('API client', () => {
  const schema = z.object({ name: z.string() });
  const reply = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  const error = (code: string) => ({ error: { code, message: 'No.', requestId: 'r', retryAfter: 9 } });
  afterEach(() => {
    vi.unstubAllGlobals();
    session.token = null;
    session.expired = () => {};
  });

  it('sends the token and checks the answer', async () => {
    session.token = 'abc';
    reply(200, { name: 'Amina', extra: 1 });
    expect(await api('GET', '/x', schema)).toEqual({ name: 'Amina' });
    expect(vi.mocked(fetch).mock.calls[0]![1]!.headers).toMatchObject({ Authorization: 'Bearer abc' });
    reply(200, { name: 5 });
    await expect(api('GET', '/x', schema)).rejects.toThrow();
  });
  it('tells a refusal, an outage and an expired session apart', async () => {
    session.expired = vi.fn();
    reply(409, error('PRICE_CHANGED'));
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ code: 'PRICE_CHANGED', retryAfter: 9 });
    reply(502, '<html>');
    await expect(api('GET', '/x', schema)).rejects.toBeInstanceOf(ApiError);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network request failed')));
    await expect(api('GET', '/x', schema)).rejects.toBeInstanceOf(OfflineError);
    reply(401, error('UNAUTHENTICATED'));
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ status: 401 });
    expect(session.expired).not.toHaveBeenCalled(); // a guest has no session to lose
    session.token = 'old';
    await expect(api('GET', '/x', schema)).rejects.toMatchObject({ status: 401 });
    expect(session.expired).toHaveBeenCalledOnce();
  });
});

it('fills in the blanks in the wording', () => {
  expect(t('track.title', { number: 'K-2051' })).toBe('Order #K-2051');
});
