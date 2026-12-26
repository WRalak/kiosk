import { sql } from 'drizzle-orm';
import { newId, rows } from '../src/db';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import '../src/app';
import { MODELS } from '../src/database/model';

/**
 * The rules that keep the backend one program with separable parts. documentation/BACKEND_MODULES.md describes them;
 * this makes sure they stay true.
 */
const SRC = join(import.meta.dirname, '../src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.ts'));
const code = Object.fromEntries(files.map((f) => [f, readFileSync(join(SRC, f), 'utf8')]));
/** What each file needs while running. Types alone tie nothing together. */
const needs = Object.fromEntries(
  files.map((f) => [
    f,
    [...code[f]!.matchAll(/^(?:import|export)\s+(?!type\b)([^;]*?)from '(\.[^']+)';/gms)]
      .filter(([, names]) => !/^\{\s*(?:type [^,}]+,?\s*)+\}\s*$/.test(names!))
      .map(([, , to]) => `${normalize(join(dirname(f), to!)).replaceAll('\\', '/')}.ts`),
  ]),
);
const writers = (pattern: RegExp) => files.filter((f) => pattern.test(code[f]!));

describe('the backend’s shape', () => {
  it('has layers: routes use services, services use records, never the other way', () => {
    const layer = ['models', 'services', 'middleware', 'modules'];
    const wrong = files.flatMap((f) => {
      const mine = layer.indexOf(f.split('/')[0]!);
      return mine < 0
        ? []
        : needs[f]!.filter((n) => layer.indexOf(n.split('/')[0]!) > mine).map((n) => `${f} → ${n}`);
    });
    expect(wrong).toEqual([]);
  });

  it('has no circles, so a part can be moved out without dragging the rest along', () => {
    const done = new Set<string>();
    const circles: string[] = [];
    const visit = (f: string, path: string[]) => {
      // Tables that point at each other are one database, not program parts that need each other.
      if (f.startsWith('models/')) return;
      if (path.includes(f)) return void circles.push([...path.slice(path.indexOf(f)), f].join(' → '));
      if (done.has(f)) return;
      for (const n of needs[f] ?? []) visit(n, [...path, f]);
      done.add(f);
    };
    files.forEach((f) => visit(f, []));
    expect(circles).toEqual([]);
  });

  it('writes money, stock and order status in one place each', () => {
    expect(writers(/LedgerEntry\.(create|insert|update|delete|bulk)|new LedgerEntry/)).toEqual([
      'services/ledger.ts',
    ]);
    expect(writers(/StockMove\.(create|insert|update|delete|bulk)/)).toEqual(['services/stock.ts']);
    expect(writers(/\$inc: \{ cashInHand/)).toEqual(['services/settle.ts']);
    expect(writers(/\$push: \{ history/)).toEqual(['services/orders.ts']);
    expect(writers(/paymentStatus: 'paid', paymentMethod/)).toEqual(['services/payments.ts']);
  });

  it('never goes around the models, which hold the country and history rules', () => {
    expect(writers(/database\/client'/).filter((f) => !f.startsWith('database/'))).toEqual([
      'db.ts',
      // Emptying a development database.
      'seed.ts',
    ]);
    expect(
      writers(/\brows(<[^(]*>)?\(\s*sql`\s*(insert|update|delete)/i).filter(
        (f) => !f.startsWith('database/'),
      ),
    ).toEqual([]);
  });

  it('keeps history from being edited, and lists it for the database role', async () => {
    const history = MODELS.filter((m) => m.options.appendOnly);
    expect(history.map((m) => m.name).sort()).toEqual([
      'admin_sign_ins',
      'application_events',
      'audit_logs',
      'case_events',
      'commission_rules',
      'config_versions',
      'consents',
      'credit_moves',
      'disclosures',
      'ledger_entries',
      'order_changes',
      'order_events',
      'point_moves',
      'price_changes',
      'restricted_events',
      'role_access',
      'shop_hour_changes',
      'stock_moves',
      'ticket_events',
      'ticket_files',
    ]);
    for (const model of history) {
      await expect(model.updateOne({}, { $set: { id: newId() } })).rejects.toThrow(/can’t be/);
      await expect(model.deleteMany({})).rejects.toThrow(/can’t be/);
    }
    // The same list again, in the database itself.
    const guarded = await rows<{ name: string }>(
      sql`select tgrelid::regclass::text as name from pg_trigger where tgname like '%\\_final' order by 1`,
    );
    expect(guarded.map((g) => g.name)).toEqual(history.map((m) => m.name).sort());
  });
});
