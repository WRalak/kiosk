import type { PaymentMethod } from '@kiosk/shared-types';
import type { z } from 'zod';
import type { catalogProduct, customerOrder, Group, quoteBody } from '@kiosk/validation';

export type CatalogProduct = z.output<typeof catalogProduct>;

export interface Line {
  key: string;
  productId: string;
  name: string;
  image: string | null;
  variant?: string;
  addons: string[];
  note?: string;
  qty: number;
  /** For display until the server prices the basket. It is never sent. */
  unitPrice: number;
  ageRestricted: boolean;
  /** What the tailor asked for, by name. */
  measurements?: Record<string, string>;
}
export interface Shop {
  id: string;
  name: string;
  cover: string | null;
}
export interface BasketState {
  shop: Shop | null;
  lines: Line[];
  instructions: string;
  code: string;
  /** Identifies one checkout, so the same basket can't be ordered twice by accident. */
  clientKey: string | null;
  /** What was picked at checkout, so coming back to it doesn't mean starting again. */
  choices: Choices;
}
export interface Choices {
  fulfilment?: 'delivery' | 'pickup';
  method?: PaymentMethod;
  later?: boolean;
  /** The start of the chosen time, if one was picked. */
  slot?: number | null;
}
export const emptyBasket: BasketState = {
  shop: null,
  lines: [],
  instructions: '',
  code: '',
  clientKey: null,
  choices: {},
};
const MAX_QTY = 99;
const NOTE_MAX = 200;

export const unitPrice = (product: CatalogProduct, variant: string | undefined, addons: string[]): number =>
  (product.variants.find((v) => v.label === variant)?.price ?? product.price) +
  product.addons.filter((a) => addons.includes(a.label)).reduce((sum, a) => sum + a.price, 0);

/** "M · Blue · Chest 92 cm": what was chosen, in a line. */
export const choicesOf = (line: Pick<Line, 'variant' | 'addons' | 'measurements'>) =>
  [
    line.variant,
    ...line.addons,
    ...Object.entries(line.measurements ?? {}).map(([name, value]) => `${name} ${value}`),
  ]
    .filter(Boolean)
    .join(' · ');

export function makeLine(
  product: CatalogProduct,
  choice: {
    variant?: string;
    addons: string[];
    note?: string;
    qty: number;
    measurements?: Record<string, string>;
  },
): Line {
  const addons = [...choice.addons].sort();
  const note = choice.note?.trim() || undefined;
  const measurements = product.measurements?.length ? choice.measurements : undefined;
  return {
    key: [
      product.id,
      choice.variant ?? '',
      ...addons,
      note ?? '',
      ...Object.entries(measurements ?? {}).flat(),
    ].join('|'),
    productId: product.id,
    name: product.name,
    image: product.images[0] ?? null,
    variant: choice.variant,
    addons,
    note,
    qty: choice.qty,
    unitPrice: unitPrice(product, choice.variant, addons),
    ageRestricted: product.ageRestricted,
    ...(measurements && { measurements }),
  };
}

/** One business per basket: the caller asks first, then clears it. */
export const needsClearing = (basket: BasketState, shopId: string) =>
  basket.lines.length > 0 && basket.shop?.id !== shopId;

export function addLine(basket: BasketState, shop: Shop, line: Line): BasketState {
  const current = needsClearing(basket, shop.id) || !basket.lines.length ? emptyBasket : basket;
  const same = current.lines.some((l) => l.key === line.key);
  return {
    ...current,
    shop,
    clientKey: null,
    lines: same
      ? current.lines.map((l) =>
          l.key === line.key ? { ...line, qty: Math.min(MAX_QTY, l.qty + line.qty) } : l,
        )
      : [...current.lines, line],
  };
}

export function setQty(basket: BasketState, key: string, qty: number): BasketState {
  const lines =
    qty < 1
      ? basket.lines.filter((l) => l.key !== key)
      : basket.lines.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, qty) } : l));
  return lines.length ? { ...basket, lines, clientKey: null } : emptyBasket;
}

export const itemCount = (basket: BasketState) => basket.lines.reduce((sum, l) => sum + l.qty, 0);
export const itemsTotal = (basket: BasketState) =>
  basket.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);

/** Only choices leave the phone. The server works out every amount. */
export const toItems = (basket: BasketState): z.input<typeof quoteBody>['items'] =>
  basket.lines.map(({ productId, variant, addons, note, qty, measurements }) => ({
    productId,
    variant,
    addons,
    note,
    qty,
    ...(measurements && { measurements }),
  }));

/** What everyone in a group chose, as one basket for the host to pay. Each line says who it is for. */
export function fromGroup(
  group: Group,
  products: CatalogProduct[],
  shop: Shop,
  label: (name: string) => string,
): BasketState {
  let basket = emptyBasket;
  for (const person of group.people)
    for (const item of person.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product?.inStock) continue;
      const note = [person.you ? '' : label(person.name), item.note].filter(Boolean).join(': ');
      const { addons, qty, measurements } = item;
      basket = addLine(
        basket,
        shop,
        makeLine(product, {
          variant: item.variant ?? undefined,
          addons,
          note: note.slice(0, NOTE_MAX),
          qty,
          measurements,
        }),
      );
    }
  return basket;
}

/** Rebuilds a past order from what the business sells today, leaving out what has gone. */
export function reorder(
  order: z.output<typeof customerOrder>,
  products: CatalogProduct[],
  shop: Shop,
): { basket: BasketState; missing: string[] } {
  let basket = emptyBasket;
  const missing: string[] = [];
  for (const item of order.items) {
    const product = products.find((p) => p.id === item.productId);
    const variant = item.variant ?? undefined;
    const measured = Object.fromEntries((item.measurements ?? []).map((m) => [m.label, m.value]));
    const known =
      product?.inStock &&
      !product.prescription &&
      (product.variants.length ? product.variants.some((v) => v.label === variant && v.inStock) : !variant) &&
      // A tailor who asks for something new now has to be told it.
      product.measurements.every((name) => measured[name]);
    if (!known) {
      missing.push(item.name);
      continue;
    }
    const addons = item.addons.map((a) => a.label).filter((l) => product.addons.some((a) => a.label === l));
    basket = addLine(
      basket,
      shop,
      makeLine(product, { variant, addons, note: item.note ?? '', qty: item.qty, measurements: measured }),
    );
  }
  return { basket, missing };
}
