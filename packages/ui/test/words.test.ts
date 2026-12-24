import type { Tracking } from '@kiosk/validation';
import { describe, expect, it } from 'vitest';
import { addWords, t, type SharedKey } from '../src/i18n';
import { stageText } from '../src/stage';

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

it('shows an unknown word as itself instead of breaking the page', () => {
  expect(t('stock.brand_new' as SharedKey)).toBe('stock.brand_new');
});

it('lets an app add words, and say a shared one its own way', () => {
  const own = addWords({ 'test.hello': 'Hello {name}', 'common.back': 'Go back' });
  expect(own('test.hello', { name: 'Amina' })).toBe('Hello Amina');
  expect(t('common.back')).toBe('Go back');
});
