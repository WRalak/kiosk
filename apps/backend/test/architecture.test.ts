import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import '../src/app';
import { APPEND_ONLY } from '../src/models/types';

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
    expect(writers(/\.bulkWrite\(|\.insertMany\(|\w\.collection\.(?!name)/)).toEqual([]);
  });

  it('keeps history from being edited, and lists it for the database role', async () => {
    expect([...APPEND_ONLY].sort()).toEqual([
      'auditLogs',
      'commissionRules',
      'configVersions',
      'creditMoves',
      'ledgerEntries',
      'pointMoves',
      'stockMoves',
    ]);
    for (const model of Object.values(mongoose.models))
      if (APPEND_ONLY.includes(model.collection.name)) {
        await expect(model.updateOne({}, { $set: { at: new Date() } }).exec()).rejects.toThrow(/can’t be/);
        await expect(model.deleteMany({}).exec()).rejects.toThrow(/can’t be/);
      }
  });
});
