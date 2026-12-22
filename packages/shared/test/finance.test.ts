import { describe, expect, it } from 'vitest';
import {
  CONFIG,
  CONFIG_KEYS,
  deliveryConfig,
  deliveryPrice,
  distanceKm,
  percentOf,
  riderPay,
  riderPayConfig,
  serviceFee,
  serviceFeeConfig,
} from '../src';

describe('settings', () => {
  it('has a complete launch value for every group', () => {
    for (const key of CONFIG_KEYS) expect(() => CONFIG[key].parse({}), key).not.toThrow();
    expect(CONFIG.ads.parse({}).on).toBe(false);
    expect(CONFIG.subscriptions.parse({}).on).toBe(false);
  });
  it('refuses bands that are out of order or leave a gap', () => {
    expect(serviceFeeConfig.safeParse({ bands: [{ upTo: 500, fee: 1 }] }).success).toBe(false);
    expect(
      serviceFeeConfig.safeParse({
        bands: [
          { upTo: 500, fee: 1 },
          { upTo: 400, fee: 1 },
          { upTo: null, fee: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(
      deliveryConfig.safeParse({
        bands: [
          { upToKm: 4, fee: 1 },
          { upToKm: 2, fee: 1 },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('money', () => {
  it('rounds percentages to the nearest shilling without floating-point drift', () => {
    expect(percentOf(9500, 5)).toBe(475);
    expect(percentOf(50, 5)).toBe(3); // 2.5 rounds up
    expect(percentOf(49, 5)).toBe(2);
    expect(percentOf(1000, 7.25)).toBe(73);
    expect(percentOf(3, 0)).toBe(0);
    expect(percentOf(99_999_999, 100)).toBe(99_999_999);
  });
  it.each([
    [0, 10],
    [499, 10],
    [500, 15],
    [1500, 15],
    [1501, 20],
  ])('charges the service fee band for KSh %i', (subtotal, fee) =>
    expect(serviceFee(serviceFeeConfig.parse({}), subtotal)).toBe(fee),
  );
  it('can waive the service fee', () =>
    expect(serviceFee(serviceFeeConfig.parse({ waived: true }), 800)).toBe(0));
});

describe('delivery price', () => {
  const launch = deliveryConfig.parse({});
  it.each([
    [0, 60],
    [2, 60],
    [2.1, 80],
    [4, 80],
    [6, 110],
    [8, 140],
    [8.1, 160],
    [10, 180],
  ])('for %f km', (km, fee) => expect(deliveryPrice(launch, { km, zoneFee: 99 })).toEqual({ fee, surge: 0 }));
  it('stops at the furthest distance', () =>
    expect(deliveryPrice(launch, { km: 20.1, zoneFee: 0 })).toBeNull());
  it('caps surge, adds area charges and keeps a minimum', () => {
    const config = deliveryConfig.parse({
      surge: { on: true, percent: 90, maxPercent: 50 },
      zoneExtra: { Likoni: 40 },
      minimumFee: 70,
    });
    expect(deliveryPrice(config, { km: 1, zoneFee: 0 })).toEqual({ fee: 105, surge: 35 });
    expect(deliveryPrice(config, { km: 1, to: 'Likoni', zoneFee: 0 })).toEqual({ fee: 150, surge: 50 });
  });
  it('can charge by zone instead', () =>
    expect(deliveryPrice(deliveryConfig.parse({ mode: 'zone' }), { km: 9, zoneFee: 80 })?.fee).toBe(80));
  it('measures distance', () => {
    expect(distanceKm([39.713, -4.033], [39.717, -3.997])).toBeCloseTo(4, 0);
    expect(distanceKm([39.7, -4], [39.7, -4])).toBe(0);
  });
});

describe('rider pay', () => {
  const at = new Date('2026-12-22T15:30:00Z'); // 18:30 in Kenya
  const drop = { estate: 'Bamburi' };
  it('pays the first drop, extra drops and failed drops', () => {
    const config = riderPayConfig.parse({});
    expect(riderPay(config, { drops: [drop], km: 3, at }).total).toBe(150);
    expect(riderPay(config, { drops: [drop, drop], km: 3, at }).total).toBe(280);
    expect(riderPay(config, { drops: [drop, { ...drop, failed: true }], km: 3, at }).total).toBe(210);
    expect(riderPay(config, { drops: [{ ...drop, failed: true }], km: 3, at }).total).toBe(60);
  });
  it('adds distance, area, peak and waiting, each on its own line', () => {
    const config = riderPayConfig.parse({
      firstDrop: 75,
      includedKm: 3,
      perExtraKm: 10,
      zoneBonus: { Bamburi: 20 },
      peak: [{ from: '17:00', to: '20:00', bonusPerDrop: 25 }],
      perWaitMinute: 2,
    });
    const pay = riderPay(config, { drops: [drop], km: 4.2, at, waitMinutes: 15 });
    expect(pay.lines.map((l) => l.amount)).toEqual([75, 20, 20, 25, 10]);
    expect(pay.total).toBe(150);
    expect(riderPay(config, { drops: [drop], km: 1, at: new Date('2026-12-22T09:00:00Z') }).total).toBe(95);
  });
  it('covers a peak time that crosses midnight', () => {
    const config = riderPayConfig.parse({ peak: [{ from: '22:00', to: '02:00', bonusPerDrop: 30 }] });
    expect(riderPay(config, { drops: [drop], km: 1, at: new Date('2026-12-22T21:30:00Z') }).total).toBe(180);
  });
});
