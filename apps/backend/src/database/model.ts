import { is, SQL, sql } from 'drizzle-orm';

import {
  getTableConfig,
  PgArray,
  PgDialect,
  PgJsonb,
  type AnyPgColumn,
  type PgTable,
} from 'drizzle-orm/pg-core';
import { zoneOffset } from '@kiosk/utilities';
import { countryScope } from '../country';
import { columnName } from './columns';
import { DatabaseError, run, type Tx } from './client';

/**
 * Reading and writing whole records. Conditions are written as objects, such as `{ status: 'open', total: { $gte: 5 } }`,
 * and become parameters, never text. Totals and reports are written in SQL with `rows`.
 */

const dialect = new PgDialect({ casing: 'snake_case' });

const send = (query: SQL, session?: Tx | null) => {
  const { sql: text, params } = dialect.sqlToQuery(query);
  return run(text, params, session);
};
export const rows = async <T>(query: SQL, session?: Tx | null): Promise<T[]> =>
  (await send(query, session)).rows as T[];

type Raw<T extends PgTable> = T['$inferSelect'];
type Plain<V> = Exclude<V, null>;
type Dotted = `${string}.${string}`;
type Own<R> = Exclude<keyof R & string, Dotted>;
type GroupOf<K> = K extends `${infer G}.${string}` ? G : never;
type Member<R, G extends string> = {
  [K in keyof R & `${G}.${string}` as K extends `${G}.${infer N}` ? N : never]: Plain<R[K]>;
};
type Empty<R> = { [K in keyof R]: null extends R[K] ? K : never }[keyof R];
type Tidy<T> = { [K in keyof T]: T[K] };
/** Columns named `address.estate` and `address.house` are read and written as `address: { estate, house }`. */
export type Doc<T extends PgTable> = Tidy<
  { [K in Exclude<Own<Raw<T>>, Empty<Raw<T>>>]: Raw<T>[K] } & {
    [K in Own<Raw<T>> & Empty<Raw<T>>]?: Plain<Raw<T>[K]>;
  } & {
    [
      G in GroupOf<keyof Raw<T>> as `${G}.` extends `${infer P}.`
        ? Extract<Empty<Raw<T>>, `${P}.${string}`> extends never
          ? G
          : never
        : never
    ]: Member<Raw<T>, G>;
  } & {
    [
      G in GroupOf<keyof Raw<T>> as Extract<Empty<Raw<T>>, `${G}.${string}`> extends never ? never : G
    ]?: Member<Raw<T>, G>;
  }
>;

type Key<T extends PgTable> = Own<Raw<T>> | GroupOf<keyof Raw<T>> | Dotted;
export type Filter<T extends PgTable = PgTable> = { [K in Key<T>]?: unknown } & {
  $or?: Filter<T>[];
  $and?: Filter<T>[];
  $sql?: SQL;
};
type Values<T extends PgTable> = { [K in Key<T>]?: unknown };
export interface Update<T extends PgTable> {
  $set?: Values<T>;
  $setOnInsert?: Values<T>;
  $unset?: { [K in Key<T>]?: number };
  $inc?: Values<T>;
  /** For lists of words: added unless already there. */
  $addToSet?: Values<T>;
  /** For lists of records. */
  $push?: Values<T>;
}
interface Within {
  session?: Tx | null | undefined;
}
interface UpdateOptions<T extends PgTable> extends Within {
  upsert?: boolean;
  sort?: Sort<T>;
}
export type Sort<T extends PgTable> = { [K in Key<T>]?: 1 | -1 };

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;
const isAsk = (v: unknown): v is Record<string, unknown> =>
  isPlain(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k.startsWith('$'));
const both = (parts: SQL[], word: 'and' | 'or') =>
  parts.length ? sql`(${sql.join(parts, sql.raw(` ${word} `))})` : word === 'and' ? sql`true` : sql`false`;
/** PostgreSQL writes the edge of a word as `\y`; its `\b` is a backspace, which matches nothing. */
export const pattern = (r: RegExp) => r.source.replace(/\\b/g, '\\y');
const array = (values: unknown[]) => sql`${sql.param(values)}`;

export interface Options {
  /** Never read unless asked for by name with `+`. */
  hidden?: string[];
  /** Deleted this many seconds after the time in this column. */
  expires?: [column: string, seconds: number];
  /** Kept past that time while this is true. */
  unless?: SQL;
  /** History: rows can be added, and nothing else. The database refuses too. */
  appendOnly?: string;
}

export class Query<R, T extends PgTable> implements PromiseLike<R> {
  private order: SQL[] = [];
  private most?: number;
  private past?: number;
  private only?: string[];
  private asked: string[] = [];
  private tx?: Tx | null;
  private lock?: 'no key update' | 'share';
  private missing?: () => Error;

  constructor(
    private readonly model: Model<T>,
    private readonly filter: Filter<T>,
    private readonly one: boolean,
    { session }: Within = {},
  ) {
    this.tx = session ?? null;
  }
  sort(by: Sort<T>): this {
    this.order = this.model.orderBy(by);
    return this;
  }
  nearest(key: Own<Raw<T>>, [lng, lat]: readonly [number, number]): this {
    this.order = [sql`${this.model.column(key)} <-> point(${lng}, ${lat})`];
    return this;
  }
  limit(n: number): this {
    this.most = n;
    return this;
  }
  skip(n: number): this {
    this.past = n;
    return this;
  }
  exec(): Promise<R> {
    return this.run();
  }
  /** Only these fields: `'name phone'`. `+pinHash` adds a hidden one to the usual fields. */
  select(fields: string): this {
    const names = fields.split(/\s+/).filter(Boolean);
    this.asked = names.filter((n) => n.startsWith('+')).map((n) => n.slice(1));
    const usual = names.filter((n) => !n.startsWith('+'));
    if (usual.length) this.only = ['id', ...usual];
    return this;
  }
  session(session: Tx | null | undefined): this {
    this.tx = session ?? null;
    return this;
  }
  /** Nobody else can change these until the transaction ends. */
  forUpdate(): this {
    this.lock = 'no key update';
    return this;
  }
  /** Others may read these too, and nobody can change them until the transaction ends. */
  forShare(): this {
    this.lock = 'share';
    return this;
  }
  orFail(error: () => Error = () => new Error(`${this.model.name}: not found`)): Query<NonNullable<R>, T> {
    this.missing = error;
    return this as unknown as Query<NonNullable<R>, T>;
  }
  private get tail(): SQL {
    const parts: SQL[] = [];
    if (this.order.length) parts.push(sql`order by ${sql.join(this.order, sql`, `)}`);
    const most = this.one ? 1 : this.most;
    if (most !== undefined) parts.push(sql`limit ${most}`);
    if (this.past) parts.push(sql`offset ${this.past}`);
    if (this.lock) parts.push(sql.raw(`for ${this.lock}`));
    return parts.length ? sql.join([sql``, ...parts], sql` `) : sql``;
  }
  /** Every different value of one field. */
  async distinct<K extends Own<Raw<T>>>(key: K): Promise<NonNullable<Raw<T>[K]>[]> {
    const column = this.model.column(key);
    const found = await rows<{ v: unknown }>(
      sql`select distinct ${column} as v from ${this.model.table} where ${this.model.where(this.filter)} and ${column} is not null`,
      this.tx,
    );
    return found.map((r) => column.mapFromDriverValue(r.v) as NonNullable<Raw<T>[K]>);
  }
  private async run(): Promise<R> {
    const found = await rows<Record<string, unknown>>(
      sql`select ${this.model.fields(this.only, this.asked)} from ${this.model.table} where ${this.model.where(this.filter)}${this.tail}`,
      this.tx,
    );
    if (this.missing && !found.length) throw this.missing();
    const docs = found.map((r) => this.model.read(r));
    return (this.one ? (docs[0] ?? null) : docs) as R;
  }
  then<A = R, B = never>(
    ok?: ((value: R) => A | PromiseLike<A>) | null,
    bad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.run().then(ok, bad);
  }
  catch<B = never>(bad: (reason: unknown) => B | PromiseLike<B>): Promise<R | B> {
    return this.run().catch(bad);
  }
}

export const MODELS: Model<PgTable>[] = [];

export class Model<T extends PgTable> {
  readonly name: string;
  readonly columns: Record<string, AnyPgColumn>;
  private readonly keys = new Map<string, string>();
  private readonly groups = new Map<string, string[]>();

  constructor(
    readonly table: T,
    readonly options: Options = {},
  ) {
    this.name = getTableConfig(table).name;
    this.columns = Object.fromEntries(
      Object.entries(table as unknown as Record<string, AnyPgColumn>).filter(([, c]) => c?.table === table),
    );
    for (const key of Object.keys(this.columns)) {
      this.keys.set(columnName(key), key);
      const [group, member] = key.split('.') as [string, string?];
      if (member) this.groups.set(group, [...(this.groups.get(group) ?? []), key]);
    }
    MODELS.push(this as unknown as Model<PgTable>);
  }

  column(key: string): AnyPgColumn {
    const column = this.columns[key];
    if (!column) throw new Error(`${this.name} has no field "${key}"`);
    return column;
  }
  private target = (key: string) => sql.identifier(columnName(this.column(key) && key));

  fields(only?: string[], asked: string[] = []): SQL {
    const hidden = (this.options.hidden ?? []).filter((k) => !asked.includes(k));
    const keys = only
      ? [...new Set(only.flatMap((k) => this.groups.get(k) ?? k)), ...asked]
      : Object.keys(this.columns).filter((k) => !hidden.includes(k));
    return sql.join(
      keys.map((k) => this.target(k)),
      sql`, `,
    );
  }
  read(row: Record<string, unknown>): Doc<T> {
    const doc: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(row)) {
      if (value === null) continue;
      const key = this.keys.get(name)!;
      const plain = this.columns[key]!.mapFromDriverValue(value);
      const [group, member] = key.split('.') as [string, string?];
      if (member) ((doc[group] ??= {}) as Record<string, unknown>)[member] = plain;
      else doc[group] = plain;
    }
    return doc as Doc<T>;
  }

  orderBy(by: Sort<T>): SQL[] {
    return Object.entries(by).map(([key, way]) => {
      const column = this.column(key);
      // Records without a value count as the smallest.
      const empty = column.notNull ? sql`` : way === 1 ? sql` nulls first` : sql` nulls last`;
      return sql`${column} ${sql.raw(way === 1 ? 'asc' : 'desc')}${empty}`;
    });
  }

  /** The condition for a query, always inside the country being worked in. */
  where(filter: Filter<T>): SQL {
    const parts = this.parts(filter);
    const scope = this.columns.country && !('country' in filter) ? countryScope() : null;
    if (scope) parts.unshift(sql`${this.columns.country} = ${scope}`);
    return both(parts, 'and');
  }
  private parts(filter: Filter<T>): SQL[] {
    return Object.entries(filter).map(([key, value]) => {
      if (key === '$sql') return value as SQL;
      if (key === '$or' || key === '$and')
        return both(
          (value as Filter<T>[]).map((f) => both(this.parts(f), 'and')),
          key === '$or' ? 'or' : 'and',
        );
      // An id that was never set would otherwise quietly match something else.
      if (value === undefined) throw new Error(`${this.name}.${key}: asked for undefined`);
      return this.condition(key, value);
    });
  }
  private condition(key: string, value: unknown): SQL {
    const column = this.columns[key];
    if (column) return this.compare(column, value, (v) => sql.param(this.plain(column, v), column));
    const group = this.groups.get(key);
    if (group) {
      const there = value !== null && (value as { $exists?: boolean }).$exists === true;
      return sql`${this.columns[group[0]!]} is ${sql.raw(there ? 'not null' : 'null')}`;
    }
    const [head, member] = key.split('.') as [string, string?];
    const holder = this.column(head);
    if (!member) throw new Error(`${this.name} has no field "${key}"`);
    // Inside a list of records: any of them.
    if (!is(holder, PgJsonb)) {
      const wanted = isAsk(value) ? value : { $in: [value] };
      if (!Array.isArray(wanted.$in) || Object.keys(wanted).length > 1)
        throw new Error(`${this.name}.${key}: only a value or $in`);
      return both(
        wanted.$in.map((v) => sql`${holder} @> ${JSON.stringify([{ [member]: v }])}::jsonb`),
        'or',
      );
    }
    return this.compare(
      sql`${holder} ->> ${sql.raw(`'${member.replace(/\W/g, '')}'`)}`,
      value,
      (v) => sql`${String(v)}`,
    );
  }
  private plain(column: AnyPgColumn, value: unknown): unknown {
    return column.dataType === 'date' && !(value instanceof Date) ? new Date(value as string) : value;
  }
  private compare(
    target: AnyPgColumn | SQL,
    value: unknown,
    param: (v: unknown) => SQL | ReturnType<typeof sql.param>,
  ): SQL {
    if (value === null) return sql`${target} is null`;
    if (value instanceof RegExp)
      return sql`${target} ${sql.raw(value.flags.includes('i') ? '~*' : '~')} ${pattern(value)}`;
    const words = is(target, PgArray);
    const item = (v: unknown) => sql`${String(v)}`;
    if (!isAsk(value)) return words ? sql`${item(value)} = any(${target})` : sql`${target} = ${param(value)}`;
    return both(
      Object.entries(value).map(([ask, v]) => {
        if (v === undefined) throw new Error(`${this.name}: ${ask} asked for undefined`);
        switch (ask) {
          case '$exists':
            return sql`${target} is ${sql.raw(v ? 'not null' : 'null')}`;
          case '$ne':
            if (words) return sql`not (${item(v)} = any(${target}))`;
            return v === null ? sql`${target} is not null` : sql`${target} is distinct from ${param(v)}`;
          case '$in':
          case '$nin': {
            const values = v as unknown[];
            const some = values.filter((x) => x !== null);
            const empty = some.length < values.length;
            const listed = words
              ? sql`${target} && ${array(some)}::text[]`
              : some.length
                ? sql`${target} in (${sql.join(
                    some.map((x) => param(x)),
                    sql`, `,
                  )})`
                : sql`false`;
            const inside = empty ? sql`(${target} is null or ${listed})` : listed;
            return ask === '$in' ? inside : sql`(${inside}) is not true`;
          }
          case '$gt':
            return sql`${target} > ${param(v)}`;
          case '$gte':
            return sql`${target} >= ${param(v)}`;
          case '$lt':
            return sql`${target} < ${param(v)}`;
          case '$lte':
            return sql`${target} <= ${param(v)}`;
          case '$elemMatch':
            return sql`${target} @> ${JSON.stringify([v])}::jsonb`;
          default:
            throw new Error(`${this.name}: ${ask} isn’t known`);
        }
      }),
      'and',
    );
  }

  find(filter: Filter<T> = {}, options: Within = {}): Query<Doc<T>[], T> {
    return new Query(this, filter, false, options);
  }
  findOne(filter: Filter<T> = {}, options: Within = {}): Query<Doc<T> | null, T> {
    return new Query(this, filter, true, options);
  }
  findById(id: string, options: Within = {}): Query<Doc<T> | null, T> {
    return new Query(this, { id } as unknown as Filter<T>, true, options);
  }
  async count(filter: Filter<T> = {}, { session }: Within = {}): Promise<number> {
    const [row] = await rows<{ n: number }>(
      sql`select count(*) as n from ${this.table} where ${this.where(filter)}`,
      session,
    );
    return row!.n;
  }
  async exists(filter: Filter<T>, { session }: Within = {}): Promise<boolean> {
    const [row] = await rows<{ yes: boolean }>(
      sql`select exists (select 1 from ${this.table} where ${this.where(filter)}) as yes`,
      session,
    );
    return row!.yes;
  }
  /** Totals: `Order.totals({ n: sql`count(*)` }, { status: 'open' })`. Add `group by 1` and the rest as `tail`. */
  totals<R>(pick: { [K in keyof R]: SQL }, filter: Filter<T>, tail?: SQL, session?: Tx | null): Promise<R[]> {
    const picked = Object.entries(pick).map(
      ([name, value]) => sql`${value as SQL} as ${sql.identifier(name)}`,
    );
    return rows<R>(
      sql`select ${sql.join(picked, sql`, `)} from ${this.table} where ${this.where(filter)} ${tail ?? sql``}`,
      session,
    );
  }
  distinct<K extends Own<Raw<T>>>(key: K, filter: Filter<T> = {}): Promise<NonNullable<Raw<T>[K]>[]> {
    return this.find(filter).distinct(key);
  }

  /** `{ address: { estate } }` and `{ 'address.estate' }` both become the column's own name. */
  private flat(values: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      const group = this.groups.get(key);
      if (!group) {
        this.column(key);
        out[key] = value;
      } else {
        const given = (value ?? {}) as Record<string, unknown>;
        for (const name of Object.keys(given))
          if (!group.includes(`${key}.${name}`))
            throw new Error(`${this.name} has no field "${key}.${name}"`);
        for (const full of group) out[full] = given[full.slice(key.length + 1)] ?? null;
      }
    }
    return out;
  }
  private value(key: string, value: unknown): SQL {
    if (value instanceof SQL) return value;
    const column = this.column(key);
    return value === null ? sql`null` : sql`${sql.param(this.plain(column, value), column)}`;
  }

  private insert(values: Record<string, unknown>[]): SQL {
    const flat = values.map((v) => {
      const doc = this.flat(v);
      for (const [key, column] of Object.entries(this.columns))
        if (doc[key] == null && column.defaultFn) doc[key] = column.defaultFn();
        // A group left out, or a member left out, still gets the column's default.
        else if (doc[key] === null && column.hasDefault) delete doc[key];
      return doc;
    });
    const keys = [...new Set(flat.flatMap((d) => Object.keys(d)))];
    return sql`insert into ${this.table} (${sql.join(
      keys.map((k) => this.target(k)),
      sql`, `,
    )}) values ${sql.join(
      flat.map(
        (d) =>
          sql`(${sql.join(
            keys.map((k) => (k in d ? this.value(k, d[k]) : sql`default`)),
            sql`, `,
          )})`,
      ),
      sql`, `,
    )}`;
  }
  create(doc: Values<T>, options?: Within): Promise<Doc<T>>;
  create(docs: Values<T>[], options?: Within): Promise<Doc<T>[]>;
  async create(given: Values<T> | Values<T>[], { session }: Within = {}): Promise<Doc<T> | Doc<T>[]> {
    const many = Array.isArray(given);
    const docs = many ? given : [given];
    if (!docs.length) return [];
    const saved = await rows<Record<string, unknown>>(
      sql`${this.insert(docs)} returning ${this.fields(undefined, this.options.hidden)}`,
      session,
    );
    const out = saved.map((r) => this.read(r));
    return many ? out : out[0]!;
  }

  private changes(update: Update<T>): SQL {
    if (this.options.appendOnly) throw new Error(`${this.options.appendOnly} can’t be changed or deleted`);
    const set = new Map<string, SQL>();
    for (const [key, value] of Object.entries(this.flat(update.$set ?? {})))
      set.set(key, this.value(key, value));
    for (const key of Object.keys(update.$unset ?? {}))
      for (const name of this.groups.get(key) ?? [key]) set.set(name, sql`null`);
    for (const [key, by] of Object.entries(update.$inc ?? {}))
      if (by !== undefined) set.set(key, sql`coalesce(${this.target(key)}, 0) + ${by}`);
    for (const [key, value] of Object.entries(update.$addToSet ?? {})) {
      const more = array((value as { $each?: string[] }).$each ?? [value]);
      set.set(
        key,
        sql`${this.target(key)} || array(select w from unnest(${more}::text[]) w where w <> all(${this.target(key)}))`,
      );
    }
    for (const [key, value] of Object.entries(update.$push ?? {}))
      set.set(key, sql`${this.target(key)} || ${JSON.stringify([value])}::jsonb`);
    if (!set.size && !update.$setOnInsert) throw new Error(`${this.name}: nothing to change`);
    for (const [key, column] of Object.entries(this.columns))
      if (column.onUpdateFn && !set.has(key)) set.set(key, this.value(key, column.onUpdateFn()));
    // Something to set, so that a record which is only meant to exist is still found and returned.
    if (!set.size) set.set('id', sql`${this.target('id')}`);
    return sql.join(
      [...set].map(([key, value]) => sql`${this.target(key)} = ${value}`),
      sql`, `,
    );
  }
  /** One record. The lock makes a second writer wait, then look at the condition again. */
  private first(filter: Filter<T>, sort?: Sort<T>): SQL {
    const order = sort ? sql` order by ${sql.join(this.orderBy(sort), sql`, `)}` : sql``;
    return sql`${this.target('id')} = (select ${this.columns.id} from ${this.table} where ${this.where(filter)}${order} limit 1 for no key update)`;
  }
  private async write(filter: Filter<T>, update: Update<T>, options: UpdateOptions<T>) {
    const change = () =>
      rows<Record<string, unknown>>(
        sql`update ${this.table} set ${this.changes(update)} where ${this.first(filter, options.sort)} returning ${this.fields()}`,
        options.session,
      );
    let [row] = await change();
    if (row || !options.upsert) return { row, added: false };
    // Start from what was looked for, then what is set.
    const start = Object.fromEntries(
      Object.entries(filter).filter(([k, v]) => !k.startsWith('$') && !isAsk(v) && !(v instanceof RegExp)),
    );
    const doc = { ...start, ...update.$inc, ...update.$setOnInsert, ...update.$set };
    for (const [key, value] of Object.entries(update.$push ?? {}))
      doc[key as keyof typeof doc] = [value] as never;
    [row] = await rows<Record<string, unknown>>(
      sql`${this.insert([doc])} on conflict do nothing returning ${this.fields()}`,
      options.session,
    );
    if (row) return { row, added: true };
    // Somebody added it a moment ago. If it still doesn't match, it is there but not as asked.
    [row] = await change();
    if (!row) throw new DatabaseError({ message: `${this.name}: already there`, code: '23505' } as never);
    return { row, added: false };
  }
  /** Changes one record and gives it back as it now is. */
  findOneAndUpdate(filter: Filter<T>, update: Update<T>, options: UpdateOptions<T> = {}): Change<Doc<T>> {
    return new Change(async () => {
      const { row } = await this.write(filter, update, options);
      return row ? this.read(row) : null;
    }, this.name);
  }
  async updateOne(filter: Filter<T>, update: Update<T>, options: UpdateOptions<T> = {}) {
    const { row, added } = await this.write(filter, update, options);
    return { matchedCount: Number(!!row && !added), upsertedCount: Number(added) };
  }
  async updateMany(filter: Filter<T>, update: Update<T>, { session }: Within = {}) {
    const found = await send(
      sql`update ${this.table} set ${this.changes(update)} where ${this.where(filter)}`,
      session,
    );
    return { matchedCount: found.rowCount ?? 0 };
  }
  async deleteMany(filter: Filter<T>, { session }: Within = {}): Promise<{ deletedCount: number }> {
    if (this.options.appendOnly) throw new Error(`${this.options.appendOnly} can’t be changed or deleted`);
    const found = await send(sql`delete from ${this.table} where ${this.where(filter)}`, session);
    return { deletedCount: found.rowCount ?? 0 };
  }
  async deleteOne(filter: Filter<T>, { session }: Within = {}): Promise<{ deletedCount: number }> {
    if (this.options.appendOnly) throw new Error(`${this.options.appendOnly} can’t be changed or deleted`);
    const found = await send(sql`delete from ${this.table} where ${this.first(filter)}`, session);
    return { deletedCount: found.rowCount ?? 0 };
  }
}

/** A change that may find nothing. */
export class Change<R> implements PromiseLike<R | null> {
  constructor(
    private readonly work: () => Promise<R | null>,
    private readonly name: string,
  ) {}
  async orFail(error: () => Error = () => new Error(`${this.name}: not found`)): Promise<R> {
    const doc = await this.work();
    if (!doc) throw error();
    return doc;
  }
  then<A = R | null, B = never>(
    ok?: ((value: R | null) => A | PromiseLike<A>) | null,
    bad?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.work().then(ok, bad);
  }
  catch<B = never>(bad: (reason: unknown) => B | PromiseLike<B>): Promise<R | null | B> {
    return this.work().catch(bad);
  }
}

export const model = <T extends PgTable>(table: T, options?: Options) => new Model(table, options);

/** Deletes what has run out: codes, sessions, limits, old positions. */
export async function sweepExpired(now = new Date()): Promise<number> {
  let gone = 0;
  for (const { table, columns, options } of MODELS) {
    if (!options.expires) continue;
    const [key, seconds] = options.expires;
    const before = new Date(now.getTime() - seconds * 1000);
    const found = await send(
      sql`delete from ${table} where ${columns[key]} < ${sql.param(before, columns[key])}${options.unless ? sql` and not (${options.unless})` : sql``}`,
    );
    gone += found.rowCount ?? 0;
  }
  return gone;
}

/** A sum that is 0, and not nothing, when there are no rows. Give `only` to count some of them. */
export const addUp = (value: AnyPgColumn | SQL, only?: SQL): SQL =>
  only ? sql`coalesce(sum(${value}) filter (where ${only}), 0)` : sql`coalesce(sum(${value}), 0)`;
const EARTH = 6_371_000;
/** Points at most this many metres away. The square finds them in the index; the formula removes its corners. */
export const within = (column: AnyPgColumn, [lng, lat]: readonly [number, number], metres: number): SQL => {
  const up = metres / 111_000;
  const across = up / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  return sql`${column} <@ box(point(${lng - across}, ${lat - up}), point(${lng + across}, ${lat + up}))
    and 2 * ${EARTH} * asin(sqrt(
      sin(radians(${column}[1] - ${lat}) / 2) ^ 2 +
      cos(radians(${lat})) * cos(radians(${column}[1])) * sin(radians(${column}[0] - ${lng}) / 2) ^ 2
    )) <= ${metres}`;
};
/** The day it was in the country being worked in, such as 2026-12-24. */
export const localDay = (column: AnyPgColumn): SQL =>
  sql`to_char(${column} at time zone ${zoneOffset()}::interval, 'YYYY-MM-DD')`;

/** What reading from this model gives: `DocOf<typeof Order>`. */
export type DocOf<M> = M extends Model<infer T> ? Doc<T> : never;

/** Text from a search box, safe to use as a pattern. */
export const like = (q: string) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
