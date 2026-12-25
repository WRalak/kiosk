import { percentOf, formatMoney } from '@kiosk/utilities';
import type { Basket } from '@kiosk/validation';
import { ApiError } from '../http/errors';
import type { BusinessDoc, ProductDoc } from '../models/marketplace';
import type { PromotionDoc } from '../models/commerce';

export interface PricedLine {
  product: ProductDoc;
  variant?: string | undefined;
  addons: { label: string; price: number }[];
  note?: string | undefined;
  measurements?: { label: string; value: string }[] | undefined;
  qty: number;
  /** The item or size price, before extras. Offers apply to this. */
  base: number;
  /** What one unit costs with its extras. */
  unitPrice: number;
}

export interface AppliedPromotion {
  promotion: PromotionDoc;
  amount: number;
  funder: 'business' | 'kiosk';
}

export interface Price {
  lines: PricedLine[];
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  /** KIOSK credit used on this order. */
  credit: number;
  discount: number;
  total: number;
  promotions: AppliedPromotion[];
  codeDiscount: number;
  commission: number;
}

const changed = (message: string) => new ApiError(409, 'BASKET_CHANGED', message);

/** Looks up every price from the products themselves. */
export function priceLines(items: Basket['items'], products: ProductDoc[]): PricedLine[] {
  return items.map((item) => {
    const product = products.find((p) => String(p.id) === item.productId);
    if (!product?.available) throw changed('Something in your basket is no longer sold. Remove it to go on.');
    if (product.flags?.prescription)
      throw new ApiError(409, 'PRESCRIPTION', `${product.name} needs a prescription. Buy it at the counter.`);

    let base = product.price;
    if (product.variants.length) {
      const size = product.variants.find((v) => v.label === item.variant);
      if (!size) throw changed(`Choose a size for ${product.name}.`);
      base = size.price;
    } else if (item.variant) throw changed(`${product.name} no longer comes in that size.`);

    const addons = [...new Set(item.addons)].map((label) => {
      const extra = product.addons.find((a) => a.label === label);
      if (!extra) throw changed(`${label} is no longer available with ${product.name}.`);
      return { label: extra.label, price: extra.price };
    });
    const asked = product.measurements;
    const measurements = asked.map((label) => {
      const value = item.measurements?.[label];
      if (!value)
        throw new ApiError(400, 'MEASUREMENTS', `Add your ${label.toLowerCase()} for ${product.name}.`);
      return { label, value };
    });
    const unitPrice = addons.reduce((sum, a) => sum + a.price, base);
    return {
      product,
      variant: item.variant,
      addons,
      note: item.note || undefined,
      ...(asked.length && { measurements }),
      qty: item.qty,
      base,
      unitPrice,
    };
  });
}

/** What one offer takes off one line. */
function lineSaving(promo: PromotionDoc, line: PricedLine): number {
  if (!promo.productIds.some((id) => id === line.product.id)) return 0;
  switch (promo.type) {
    case 'percent':
      return Math.floor((line.base * line.qty * Math.min(promo.value, 100)) / 100);
    case 'fixed':
      return Math.min(promo.value, line.base) * line.qty;
    case 'bogo':
      return Math.floor(line.qty / 2) * line.base;
    case 'deal':
      // One deal price can't cover several sizes.
      return line.variant ? 0 : Math.max(0, line.base - promo.value) * line.qty;
    case 'free_delivery':
      return 0;
  }
}

function orderSaving(promo: PromotionDoc, amount: number): number {
  if (promo.type === 'percent') return Math.floor((amount * Math.min(promo.value, 100)) / 100);
  if (promo.type === 'fixed') return Math.min(promo.value, amount);
  return 0;
}

const capped = (promo: PromotionDoc, amount: number) => Math.min(amount, promo.maxDiscount ?? Infinity);

const running = (p: PromotionDoc, now: Date) => p.active && p.startsAt <= now && p.endsAt > now;

/** The business's automatic offers: the best one per line, or the best order-wide one if that saves more. */
function automaticOffers(lines: PricedLine[], subtotal: number, promos: PromotionDoc[]): AppliedPromotion[] {
  const byPromo = new Map<PromotionDoc, number>();
  for (const line of lines) {
    let best: { promo: PromotionDoc; amount: number } | undefined;
    for (const promo of promos) {
      const amount = lineSaving(promo, line);
      if (amount > (best?.amount ?? 0)) best = { promo, amount };
    }
    if (best) byPromo.set(best.promo, (byPromo.get(best.promo) ?? 0) + best.amount);
  }
  for (const [promo, amount] of byPromo) byPromo.set(promo, capped(promo, amount));
  const lineTotal = [...byPromo.values()].reduce((a, b) => a + b, 0);

  let wide: { promo: PromotionDoc; amount: number } | undefined;
  for (const promo of promos) {
    if (promo.productIds.length) continue;
    const amount = capped(promo, orderSaving(promo, subtotal));
    if (amount > (wide?.amount ?? 0)) wide = { promo, amount };
  }
  if (wide && wide.amount > lineTotal)
    return [{ promotion: wide.promo, amount: wide.amount, funder: 'business' }];
  return [...byPromo].map(([promotion, amount]) => ({ promotion, amount, funder: 'business' }));
}

export interface PriceInput {
  business: BusinessDoc;
  products: ProductDoc[];
  items: Basket['items'];
  /** The business's own running offers that need no code. */
  offers: PromotionDoc[];
  code?: PromotionDoc | null | undefined;
  codeEntered: boolean;
  deliveryFee: number;
  serviceFee: number;
  /** The customer's KIOSK credit, if they chose to use it. */
  creditAvailable: number;
  commissionPct: number;
  /** Times this customer has already used the code. */
  codeUses: number;
  /** Where it is going; undefined for pickup or before an address is chosen. */
  estate?: string | undefined;
  isFirstOrder: boolean;
  now: Date;
}

/** Every amount on an order, in whole shillings, from database values only. */
export function priceOrder(input: PriceInput): Price {
  const { business, now, deliveryFee, serviceFee } = input;
  const lines = priceLines(input.items, input.products);
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  const eligible = (p: PromotionDoc) =>
    running(p, now) && subtotal >= p.minSpend && (!p.estates.length || p.estates.includes(input.estate!));
  const promotions = automaticOffers(lines, subtotal, input.offers.filter(eligible));
  const afterOffers = subtotal - promotions.reduce((sum, p) => sum + p.amount, 0);

  let codeDiscount = 0;
  if (input.codeEntered) {
    const { code } = input;
    const refuse = (message: string) => new ApiError(400, 'CODE_REFUSED', message);
    if (!code || !running(code, now) || (code.businessId && code.businessId !== business.id))
      throw refuse('That code isn’t valid or has ended.');
    if (code.firstOrderOnly && !input.isFirstOrder) throw refuse('That code is for your first order only.');
    if (code.maxUses != null && code.redemptions >= code.maxUses) throw refuse('That code has been used up.');
    if (code.perCustomer != null && input.codeUses >= code.perCustomer)
      throw refuse('You’ve already used that code.');
    if (afterOffers < code.minSpend)
      throw refuse(`Spend ${formatMoney(code.minSpend)} or more to use that code.`);
    if (code.estates.length && (!input.estate || !code.estates.includes(input.estate)))
      throw refuse(`That code is only for deliveries to ${code.estates.join(', ')}.`);
    if (code.type === 'free_delivery') codeDiscount = input.deliveryFee;
    else if (code.productIds.length)
      codeDiscount = Math.min(
        afterOffers,
        lines.reduce((sum, l) => sum + lineSaving(code, l), 0),
      );
    else codeDiscount = orderSaving(code, afterOffers);
    codeDiscount = capped(code, codeDiscount);
    if (codeDiscount === 0) throw refuse('That code doesn’t take anything off this order.');
    if (code.budget != null && code.spent + codeDiscount > code.budget)
      throw refuse('That code has been used up.');
    promotions.push({
      promotion: code,
      amount: codeDiscount,
      funder: code.businessId ? 'business' : 'kiosk',
    });
  }

  const discount = promotions.reduce((sum, p) => sum + p.amount, 0);
  const beforeCredit = subtotal + deliveryFee + serviceFee - discount;
  const credit = Math.min(input.creditAvailable, beforeCredit);
  const byBusiness = promotions.reduce((sum, p) => sum + (p.funder === 'business' ? p.amount : 0), 0);
  return {
    lines,
    subtotal,
    deliveryFee,
    serviceFee,
    credit,
    discount,
    total: beforeCredit - credit,
    promotions,
    codeDiscount,
    // KIOSK's own discounts don't reduce its commission; delivery is never included.
    commission: percentOf(subtotal - byBusiness, input.commissionPct),
  };
}
