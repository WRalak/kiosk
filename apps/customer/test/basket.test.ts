import { disk } from '@kiosk/utilities/testing/storage';
import type { CustomerOrder } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import {
  addLine,
  choicesOf,
  emptyBasket,
  fromGroup,
  itemCount,
  itemsTotal,
  makeLine,
  needsClearing,
  reorder,
  setQty,
  toItems,
  type CatalogProduct,
} from '@/lib/basket';
import { badge, progress, timeline } from '@/lib/order';
import { useBasket } from '@/stores/basket';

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
    { label: 'Regular', price: 450, size: 'Regular', colour: null, inStock: true },
    { label: 'Large', price: 600, size: 'Large', colour: null, inStock: true },
  ],
  addons: [{ label: 'Extra kachumbari', price: 30 }],
  inStock: true,
  prescription: false,
  ageRestricted: false,
  images: [],
  fabric: null,
  measurements: [],
  makeDays: null,
  finalSale: false,
  ...over,
});
const shop = { id: 's1', name: 'Swahili Bites', cover: null };
const large = makeLine(product(), { variant: 'Large', addons: ['Extra kachumbari'], qty: 1 });

it('turns a group’s choices into one basket, each named, at today’s prices', () => {
  const item = (over: object) => ({
    productId: 'p1',
    name: 'x',
    variant: 'Regular',
    addons: [],
    note: null,
    qty: 1,
    total: 1,
    ...over,
  });
  const group = {
    people: [
      { name: 'Host', you: true, items: [item({ qty: 2 })] },
      { name: 'Ali', you: false, items: [item({ note: 'Hot' }), item({ productId: 'gone' })] },
    ],
  } as never;
  const basket = fromGroup(group, [product()], shop, (name) => `For ${name}`);
  expect(basket.lines.map((l) => [l.qty, l.note, l.unitPrice])).toEqual([
    [2, undefined, 450],
    [1, 'For Ali: Hot', 450],
  ]);
});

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

  it('keeps clothes made to different measurements apart, and sends what was measured', () => {
    const agbada = product({ variants: [], measurements: ['Chest'], makeDays: 14 });
    const made = (Chest: string) => makeLine(agbada, { addons: [], qty: 1, measurements: { Chest } });
    const basket = addLine(addLine(emptyBasket, shop, made('102 cm')), shop, made('96 cm'));
    expect(toItems(basket).map((i) => i.measurements)).toEqual([{ Chest: '102 cm' }, { Chest: '96 cm' }]);
    expect(choicesOf(basket.lines[0]!)).toBe('Chest 102 cm');
    const past = (measurements: object[]) =>
      ({
        items: [
          { productId: 'p1', name: 'Agbada', variant: null, addons: [], note: null, qty: 1, measurements },
        ],
      }) as unknown as CustomerOrder;
    const again = reorder(past([{ label: 'Chest', value: '102 cm' }]), [agbada], shop);
    expect(again.basket.lines[0]!.measurements).toEqual({ Chest: '102 cm' });
    expect(reorder(past([]), [agbada], shop).missing).toEqual(['Agbada']);
  });

  it('leaves a size that has sold out of a repeat order', () => {
    const [regular, large] = product().variants;
    const today = product({ variants: [regular!, { ...large!, inStock: false }] });
    const order = {
      items: [{ productId: 'p1', name: 'Pilau', variant: 'Large', addons: [], note: null, qty: 1 }],
    } as unknown as CustomerOrder;
    expect(reorder(order, [today], shop).missing).toEqual(['Pilau']);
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

describe('the basket and checkout', () => {
  const pilau = {
    id: 'p1',
    name: 'Pilau',
    price: 450,
    wasPrice: null,
    variants: [],
    addons: [],
    images: [],
  } as unknown as CatalogProduct;
  it('survive closing the app, with the same key so a second tap can’t place a second order', async () => {
    useBasket
      .getState()
      .add({ id: 's1', name: 'Swahili Bites', cover: null }, makeLine(pilau, { addons: [], qty: 2 }));
    useBasket.getState().choose({ method: 'cash', fulfilment: 'pickup' });
    const key = useBasket.getState().checkoutKey();
    expect(useBasket.getState().checkoutKey()).toBe(key);
    const saved = disk.get('kiosk.basket')!;
    // As if the app had been closed: memory is empty, the phone's storage isn't.
    useBasket.setState(emptyBasket);
    disk.set('kiosk.basket', saved);
    await useBasket.persist.rehydrate();
    expect(useBasket.getState()).toMatchObject({
      clientKey: key,
      choices: { method: 'cash', fulfilment: 'pickup' },
      lines: [{ qty: 2 }],
    });
    useBasket
      .getState()
      .add({ id: 's1', name: 'Swahili Bites', cover: null }, makeLine(pilau, { addons: [], qty: 1 }));
    expect(useBasket.getState().checkoutKey()).not.toBe(key);
  });
});

it('fills in the blanks in the wording', () => {
  expect(t('track.title', { number: 'K-2051' })).toBe('Order #K-2051');
});
