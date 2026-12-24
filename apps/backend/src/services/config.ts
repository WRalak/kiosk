import type { Category } from '@kiosk/shared-types';
import {
  CONFIG,
  DEFAULT_COMMISSION,
  LAUNCH_COMMISSION,
  type ConfigKey,
  type ConfigOf,
} from '@kiosk/validation';
import type { DocOf } from '../database/model';
import { type Tx } from '../db';
import { ApiError } from '../http/errors';
import { CommissionRule, ConfigVersion } from '../models/finance';

/** Rider pay was once one amount per drop. Versions saved then are never edited, so they are read as bands. */
export function upgrade(key: ConfigKey, value: unknown): unknown {
  const old = value as Record<string, unknown> | undefined;
  if (key !== 'riderPay' || typeof old?.firstDrop !== 'number') return value ?? {};
  const { firstDrop, extraDrop, includedKm = 5, perExtraKm = 0, ...rest } = old;
  return {
    ...rest,
    firstDrop: { minimum: 0, bands: [{ upToKm: includedKm || 1, pay: firstDrop }], perKmBeyond: perExtraKm },
    extraDrop: { base: extraDrop ?? 130, perKm: 0, perExtraItem: 0 },
  };
}

/** The version in force at a moment, or the launch values if staff have never changed them. */
export async function configAt<K extends ConfigKey>(key: K, at = new Date()): Promise<ConfigOf<K>> {
  const version = await ConfigVersion.findOne({ key, effectiveFrom: { $lte: at } }).sort({
    effectiveFrom: -1,
    id: -1,
  });
  return CONFIG[key].parse(upgrade(key, version?.value)) as ConfigOf<K>;
}

export const notPast = (at: Date) => {
  // A minute's grace for clocks and form filling. Backdating would contradict orders already placed.
  if (at.getTime() < Date.now() - 60_000)
    throw new ApiError(400, 'IN_THE_PAST', 'A change can start now or later, not in the past.');
};

export async function saveConfig(
  key: ConfigKey,
  value: unknown,
  effectiveFrom: Date,
  by: string,
  note: string | undefined,
  session: Tx,
) {
  notPast(effectiveFrom);
  const [version] = await ConfigVersion.create(
    [{ key, value: checkValue(key, value), effectiveFrom, by, note }],
    { session },
  );
  return version!;
}

/** The value with its defaults filled in, or what is wrong with it. */
export function checkValue(key: ConfigKey, value: unknown) {
  const parsed = CONFIG[key].safeParse(value);
  if (!parsed.success)
    throw new ApiError(400, 'INVALID_SETTING', parsed.error.issues[0]?.message ?? 'Check the values.', {
      fields: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.') || '_', [i.message]])),
    });
  return parsed.data;
}

const said = (v: unknown): string =>
  v === null || v === undefined || v === ''
    ? 'none'
    : typeof v === 'boolean'
      ? v
        ? 'on'
        : 'off'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
/** Every field that is different, in the order it appears, named so that whoever approves it can read it. */
export function differences(
  before: unknown,
  after: unknown,
  path = '',
): { what: string; before: string; after: string }[] {
  const isObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
  // Rows of a table are compared one by one. A plain list, such as the languages, is one value.
  const group = (v: unknown) => isObject(v) || (Array.isArray(v) && v.some(isObject));
  if (!group(before) && !group(after))
    return said(before) === said(after) ? [] : [{ what: path, before: said(before), after: said(after) }];
  const [a, b] = [before ?? {}, after ?? {}] as Record<string, unknown>[];
  const rows = Array.isArray(before ?? after);
  const named = (k: string) =>
    rows
      ? `row ${Number(k) + 1}`
      : k
          .replace(/([A-Z])/g, ' $1')
          .replaceAll('_', ' ')
          .toLowerCase();
  return [...new Set([...Object.keys(a!), ...Object.keys(b!)])].flatMap((k) =>
    differences(a![k], b![k], path ? `${path}, ${named(k)}` : named(k)),
  );
}

type RuleDoc = DocOf<typeof CommissionRule>;

/** Most specific first: this business, then its category, then everyone. A promotional rate beats a standard one. */
export function pickRate(rules: RuleDoc[], business: { id: string; category: string }, at: Date) {
  const live = rules
    .filter((r) => r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo > at))
    .sort((a, b) => +b.effectiveFrom - +a.effectiveFrom || String(b.id).localeCompare(String(a.id)));
  const levels = [
    (r: RuleDoc) => Boolean(r.businessId === business.id),
    (r: RuleDoc) => !r.businessId && r.category === business.category,
    (r: RuleDoc) => !r.businessId && !r.category,
  ];
  for (const [level, applies] of levels.entries()) {
    const matching = live.filter(applies);
    const rule = matching.find((r) => r.kind === 'promotional') ?? matching[0];
    if (rule) return { pct: rule.pct, ruleId: rule.id };
    // The launch rate for a category sits below any rule for it and above a rule for everyone.
    const launch = LAUNCH_COMMISSION[business.category as Category];
    if (level === 1 && launch !== undefined) return { pct: launch, ruleId: undefined };
  }
  return { pct: DEFAULT_COMMISSION, ruleId: undefined };
}

export async function commissionFor(business: { id: string; category: string }, at = new Date()) {
  const rules = await CommissionRule.find({
    effectiveFrom: { $lte: at },
    $or: [{ businessId: business.id }, { businessId: { $exists: false } }],
  });
  return pickRate(rules, business, at);
}

export async function addCommissionRule(
  input: {
    category?: Category | undefined;
    businessId?: string | undefined;
    pct: number;
    kind: 'standard' | 'promotional';
    effectiveFrom: Date;
    effectiveTo?: Date | undefined;
    note?: string | undefined;
  },
  by: string,
  session: Tx,
) {
  notPast(input.effectiveFrom);
  checkRule(input);
  const [rule] = await CommissionRule.create([{ ...input, by }], { session });
  return rule!;
}

export function checkRule(input: {
  kind: 'standard' | 'promotional';
  effectiveFrom: Date;
  effectiveTo?: Date | undefined;
}) {
  if ((input.kind === 'promotional') !== Boolean(input.effectiveTo))
    throw new ApiError(400, 'BAD_DATES', 'A promotional rate needs an end date; a standard one has none.');
  if (input.effectiveTo && input.effectiveTo <= input.effectiveFrom)
    throw new ApiError(400, 'BAD_DATES', 'The end must be after the start.');
}
