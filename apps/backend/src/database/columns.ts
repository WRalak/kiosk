import { randomBytes } from 'node:crypto';
import { COUNTRY_CODES, CURRENCY_CODES, here } from '@kiosk/shared-types';
import { sql, type SQL } from 'drizzle-orm';
import { toSnakeCase } from 'drizzle-orm/casing';
import {
  check,
  customType,
  doublePrecision,
  getTableConfig,
  jsonb,
  text,
  timestamp,
  type AnyPgColumn,
  type PgTable,
} from 'drizzle-orm/pg-core';
import { countryNow } from '../country';

const machine = randomBytes(5).toString('hex');
let turn = randomBytes(3).readUIntBE(0, 3);
/** 24 characters, in the order they were made: the time, this process, a counter. */
export function newId(): string {
  turn = (turn + 1) % 0x1000000;
  const time = Math.floor(Date.now() / 1000);
  return time.toString(16).padStart(8, '0') + machine + turn.toString(16).padStart(6, '0');
}

export const recordId = () => text().primaryKey().$defaultFn(newId);
export const ref = (target: () => AnyPgColumn) => text().references(target);
export const country = () => text({ enum: COUNTRY_CODES }).notNull().$defaultFn(countryNow);
export const currency = () =>
  text({ enum: CURRENCY_CODES })
    .notNull()
    .$defaultFn(() => here().currency.code);
export const when = () => timestamp({ withTimezone: true, precision: 3, mode: 'date' });

const now = () => new Date();
export const created = { createdAt: when().notNull().$defaultFn(now) };
export const stamps = { ...created, updatedAt: when().notNull().$defaultFn(now).$onUpdateFn(now) };

const whole = (value: number) => {
  if (!Number.isSafeInteger(value)) throw new Error('Money must be whole shillings');
  return value;
};
/** Whole units of the currency, never below zero. The database checks both. */
export const money = customType<{ data: number; driverData: number }>({
  dataType: () => 'bigint',
  toDriver: whole,
  fromDriver: Number,
});
/** A count or an amount that may be negative. */
export const signed = customType<{ data: number; driverData: string }>({
  dataType: () => 'bigint',
  toDriver: (value) => String(whole(value)),
  fromDriver: Number,
});
export const decimal = doublePrecision;

export interface Point {
  type: 'Point';
  /** Longitude, then latitude. */
  coordinates: number[];
}
export const point = customType<{ data: Point; driverData: string | { x: number; y: number } }>({
  dataType: () => 'point',
  toDriver: ({ coordinates: [lng, lat] }) => `(${Number(lng)},${Number(lat)})`,
  fromDriver: (value) => {
    const { x, y } = value as { x: number; y: number };
    return { type: 'Point', coordinates: [x, y] };
  },
});

export const lowercase = customType<{ data: string }>({
  dataType: () => 'text',
  toDriver: (value) => value.toLowerCase(),
});
export const uppercase = customType<{ data: string }>({
  dataType: () => 'text',
  toDriver: (value) => value.toUpperCase(),
});

/** A list that belongs to its row and is always read with it. Name the keys that hold times. */
export const list = <T>(...times: (keyof T & string)[]) =>
  customType<{ data: T[]; driverData: string }>({
    dataType: () => 'jsonb',
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) =>
      (value as unknown as Record<string, unknown>[]).map((row) => {
        const out = { ...row };
        for (const key of times) if (out[key] != null) out[key] = new Date(out[key] as string);
        return out as T;
      }),
  })()
    .notNull()
    .default(sql`'[]'::jsonb`);
export const words = () =>
  text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);
export const anything = jsonb;

export const columnName = (key: string) => toSnakeCase(key);
const quoted = (values: readonly string[]) => values.map((v) => `'${v.replaceAll("'", "''")}'`).join(', ');

interface Made {
  enumValues?: readonly string[];
  baseBuilder?: { config: { enumValues?: readonly string[] } };
  customTypeParams?: { toDriver?: unknown };
}
/** The rules every table has: a choice is one of its choices, and money isn't negative. */
export function rules(table: string, columns: Record<string, AnyPgColumn>, more: Record<string, SQL> = {}) {
  const all: Record<string, SQL> = { ...more };
  for (const [key, column] of Object.entries(columns)) {
    const name = columnName(key);
    const target = sql.identifier(name);
    // Inside a table's own definition a column only knows what it was made from.
    const { config } = column as unknown as { config: Made };
    const items = config.baseBuilder?.config.enumValues;
    if (items) all[`${name}_known`] = sql`${target} <@ array[${sql.raw(quoted(items))}]::text[]`;
    else if (config.enumValues)
      all[`${name}_known`] = sql`${target} in (${sql.raw(quoted(config.enumValues))})`;
    if (config.customTypeParams?.toDriver === whole) all[`${name}_not_negative`] = sql`${target} >= 0`;
    if (key === 'id' && column.defaultFn) all.id_shape = sql`${target} ~ '^[0-9a-f]{24}$'`;
  }
  return Object.entries(all).map(([name, rule]) => check(`${table}_${name}`, rule));
}
/** Either all of these are filled in, or none. */
export const together = (...columns: AnyPgColumn[]) =>
  sql`num_nulls(${sql.join(
    columns.map((c) => sql.identifier(columnName(c.name))),
    sql`, `,
  )}) in (0, ${sql.raw(String(columns.length))})`;

export const tableName = (table: PgTable) => getTableConfig(table).name;
