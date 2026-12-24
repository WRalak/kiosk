import { describe, expect, it } from 'vitest';
import {
  deliveryEconomics,
  deliveryPrice,
  distanceKm,
  marginTable,
  percentOf,
  riderPay,
  serviceFee,
  subsidyCovers,
  type MarginConfigs,
} from '../src';
import {
  CONFIG,
  CONFIG_KEYS,
  costConfig,
  deliveryConfig,
  deliveryMarginConfig,
  riderPayConfig,
  serviceFeeConfig,
} from '@kiosk/validation';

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
  const drop = { estate: 'Bamburi', km: 1.5, items: 2 };
  const config = riderPayConfig.parse({});
  const pay = (drops: Parameters<typeof riderPay>[1]['drops'], rules = config) =>
    riderPay(rules, { drops, at }).total;

  it.each([
    [0, 75],
    [2, 75],
    [2.1, 90],
    [4, 90],
    [4.1, 110],
    [6, 110],
    [8, 130],
    [8.1, 150],
    [10.5, 190],
  ])('pays %s km at KSh %s for the first drop', (km, amount) => {
    expect(pay([{ ...drop, km }])).toBe(amount);
  });
  it('never pays less than the minimum, whatever the bands say', () => {
    const low = riderPayConfig.parse({ firstDrop: { minimum: 75, bands: [{ upToKm: 5, pay: 40 }] } });
    expect(pay([drop], low)).toBe(75);
  });
  it('works out extra drops on their own, from distance and size', () => {
    // 40 for the drop, 2 started km at 10, and 5 items past the 10 included at 2.
    const lines = riderPay(config, { drops: [drop, { ...drop, items: 15 }], at }).lines;
    expect(lines).toEqual([
      { label: 'First drop', amount: 75 },
      { label: 'Extra drops', amount: 40 },
      { label: 'Extra drops: distance', amount: 20 },
      { label: 'Extra drops: large orders', amount: 10 },
    ]);
    expect(pay([drop, { ...drop, items: 500 }])).toBe(75 + 40 + 20 + 40);
  });
  it('pays failed and cancelled drops their own way', () => {
    expect(pay([{ ...drop, failed: true }])).toBe(60);
    expect(pay([{ ...drop, cancelled: true }])).toBe(0);
    // The road to the failed door counts towards the delivery after it: 1.5 + 1.5 km is the 2 to 4 km band.
    expect(pay([{ ...drop, failed: true }, drop])).toBe(60 + 90);
    expect(pay([{ ...drop, km: 0, cancelled: true }, drop])).toBe(75);
  });
  it('adds area, peak and waiting, each on its own line', () => {
    const rules = riderPayConfig.parse({
      zoneBonus: { Bamburi: 20 },
      peak: [{ from: '17:00', to: '20:00', bonusPerDrop: 25 }],
      perWaitMinute: 2,
    });
    const at6pm = riderPay(rules, { drops: [drop], at, waitMinutes: 15 });
    expect(at6pm.lines.map((l) => l.amount)).toEqual([75, 20, 25, 10]);
    expect(riderPay(rules, { drops: [drop], at: new Date('2026-12-22T09:00:00Z') }).total).toBe(95);
  });
  it('covers a peak time that crosses midnight', () => {
    const rules = riderPayConfig.parse({ peak: [{ from: '22:00', to: '02:00', bonusPerDrop: 30 }] });
    expect(riderPay(rules, { drops: [drop], at: new Date('2026-12-22T21:30:00Z') }).total).toBe(105);
  });
});

describe('delivery margin', () => {
  const launch = (over: Partial<Record<keyof MarginConfigs, object>> = {}) =>
    ({
      delivery: deliveryConfig.parse(over.delivery ?? {}),
      riderPay: riderPayConfig.parse(over.riderPay ?? {}),
      costs: costConfig.parse(over.costs ?? {}),
      deliveryMargin: deliveryMarginConfig.parse(over.deliveryMargin ?? {}),
    }) satisfies MarginConfigs;
  const made = (over?: Parameters<typeof launch>[0], zones?: { estate: string; fee: number }[]) =>
    Object.fromEntries(marginTable(launch(over), zones).map((r) => [r.label, r.margin]));

  it('takes rider pay, processing and running costs off the fee, rounding costs up', () => {
    const c = launch({
      costs: { collectionPercent: 0.55, payoutFee: 13, operatingPerDelivery: 5, operatingPerKm: 2 },
      deliveryMargin: { minimumMargin: 10 },
    });
    const trip = { fee: 110, riderPay: 110, km: 4.2, mpesa: true };
    // 0.605 to collect and 1.3 of the payout charge make 2; running it costs 5 + 5 km at 2.
    expect(deliveryEconomics(c, trip)).toEqual({
      fee: 110,
      riderPay: 110,
      processing: 2,
      operating: 15,
      margin: -17,
      shortfall: 27,
    });
    expect(deliveryEconomics(c, { ...trip, fee: 200 }).shortfall).toBe(0);
  });
  it('shows that launch prices lose money under 4 km', () => {
    expect(made()).toEqual({
      '0 to 2 km': -15,
      '2 to 4 km': -10,
      '4 to 6 km': 0,
      '6 to 8 km': 10,
      '8 to 20 km': 10,
    });
  });
  it('finds the worst distance when bands do not line up or the last ones diverge', () => {
    expect(
      made({ riderPay: { firstDrop: { bands: [{ upToKm: 3, pay: 60 }], perKmBeyond: 50 } } }),
    ).toMatchObject({
      '2 to 3 km': 5,
      '3 to 4 km': 80 - 110,
      '8 to 20 km': 140 + 12 * 20 - (60 + 17 * 50),
    });
  });
  it('covers estates, peak times and free delivery', () => {
    const rows = made({
      delivery: { freeOver: 2000, zoneExtra: { Likoni: 30 } },
      riderPay: { zoneBonus: { Mtwapa: 40 }, peak: [{ from: '17:00', to: '20:00', bonusPerDrop: 25 }] },
    });
    expect(rows['To Likoni, 0 to 2 km']).toBe(15);
    expect(rows['To Mtwapa, 0 to 2 km']).toBe(-55);
    expect(rows['At peak times, 0 to 2 km']).toBe(-40);
    expect(Object.entries(rows).find(([k]) => k.startsWith('Free delivery'))![1]).toBe(-(130 + 12 * 20));
  });
  it('prices by estate when zones are on, using a changed zone fee first', () => {
    const zones = [
      { estate: 'Nyali', fee: 70 },
      { estate: 'Bamburi', fee: 60 },
    ];
    const rows = marginTable(
      launch({ delivery: { mode: 'zone', maxKm: 4, zoneFees: { Nyali: 120 } } }),
      zones,
    );
    expect(rows.map((r) => [r.label, r.margin])).toEqual([
      ['From Nyali, 2 to 4 km', 30],
      ['From Bamburi, 2 to 4 km', -30],
    ]);
  });
  it('covers every launch price, from KSh 30,000 a month and 20 an order', () => {
    const configs = launch();
    expect(configs.deliveryMargin.subsidy).toEqual({
      on: true,
      budget: 30_000,
      period: 'month',
      maxPerOrder: 20,
    });
    expect(marginTable(configs).every((r) => subsidyCovers(configs.deliveryMargin, 0, r.shortfall))).toBe(
      true,
    );
    expect(subsidyCovers(configs.deliveryMargin, 29_990, 15)).toBe(false);
  });
  it('needs a budget and a limit before a subsidy can be switched on', () => {
    expect(deliveryMarginConfig.safeParse({ subsidy: { on: true, budget: 0 } }).success).toBe(false);
    expect(deliveryMarginConfig.safeParse({ subsidy: { on: true, budget: 1, maxPerOrder: 1 } }).success).toBe(
      true,
    );
  });
});
