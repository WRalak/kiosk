import { FAIL_REASONS, FAIL_REASON_KEYS, PAYMENT_STATUSES, STOCK_REASONS } from '@kiosk/shared-types';
import { productBody, type Tracking } from '@kiosk/validation';
import { describe, expect, it, vi } from 'vitest';
import { problems } from '../src/lib/check';
import { t, type Key } from '../src/i18n';
import { en } from '../src/i18n/en';
import { stageText } from '../src/lib/stage';

vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in tests')));
const at = (over: Partial<Tracking>) =>
  ({ stage: 'to_pickup', etaMinutes: null, number: 'K-1', ...over }) as Tracking;

describe('what live tracking says', () => {
  it('tells the shop how far away its rider is', () => {
    expect(stageText(at({ etaMinutes: 4 }), 'business')).toBe('Rider arriving at your shop in 4 min');
    expect(stageText(at({}), 'business')).toBe('Rider on the way to your shop');
    expect(stageText(at({ stage: 'collecting' }), 'business')).toBe('Rider at your counter now');
    expect(stageText(at({ stage: 'on_the_way', etaMinutes: 9 }), 'business')).toBe(
      'Collected, 9 min to the customer',
    );
  });
  it('has words for every stage and viewer', () => {
    for (const viewer of ['customer', 'business', 'rider'] as const)
      for (const stage of ['to_pickup', 'collecting', 'on_the_way', 'arrived', 'delivered'] as const)
        expect(stageText(at({ stage }), viewer)).not.toMatch(/live\.|undefined|\{/);
  });
});

describe('wording', () => {
  it('covers every value the server can send', () => {
    const keys = [
      ...FAIL_REASONS.map((r) => `failed.${r.key}`),
      ...PAYMENT_STATUSES.map((s) => `paid.status.${s}`),
      ...[...STOCK_REASONS, 'order'].map((s) => `stock.${s}`),
      ...['requested', 'approved', 'declined', 'paid'].map((s) => `refund.${s}`),
      ...['referral', 'loyalty', 'order', 'returned', 'goodwill'].map((s) => `rewards.kind.${s}`),
      ...['earned', 'redeemed', 'expired', 'refunded'].map((s) => `rewards.kind.${s}`),
    ];
    expect(keys.filter((k) => !(k in en))).toEqual([]);
    expect(FAIL_REASON_KEYS.length).toBe(FAIL_REASONS.length);
  });
  it('shows an unknown word as itself instead of breaking the page', () => {
    expect(t('stock.brand_new' as Key)).toBe('stock.brand_new');
  });
});

describe('checking a form before it is sent', () => {
  const good = {
    name: 'Butter',
    section: 'Dairy',
    description: '',
    price: 320,
    wasPrice: null,
    variants: [],
    addons: [],
    lowStockAt: 5,
    image: null,
    prescription: false,
    ageRestricted: false,
    stock: 3,
  };
  it('names the fields that are wrong, using the same rules as the server', () => {
    expect(problems(productBody, good)).toEqual({});
    expect(Object.keys(problems(productBody, { ...good, name: '', price: Number.NaN })).sort()).toEqual([
      'name',
      'price',
    ]);
  });
});
