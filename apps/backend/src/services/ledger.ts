import { sql } from 'drizzle-orm';
import { addUp, rows } from '../database/model';
import * as t from '../models';
import { type Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import { Counter } from '../models/commerce';
import { LEDGER_ACCOUNTS, LedgerEntry, type LedgerAccount, type LedgerType } from '../models/finance';

export interface Posting {
  key: string;
  type: LedgerType;
  debit: LedgerAccount;
  credit: LedgerAccount;
  amount: number;
  reference: string;
  orderId?: string | undefined;
  businessId?: string | undefined;
  riderId?: string | undefined;
  accountId?: string | undefined;
  reverses?: string | undefined;
  simulated?: boolean | undefined;
  meta?: object | undefined;
  /** Only for costs paid before they were recorded. */
  at?: Date;
}

/**
 * The only way money is recorded. It always runs inside the transaction that makes the change, and a
 * repeated key aborts that transaction. Zero amounts are skipped.
 */
export async function post(postings: Posting[], actor: string, session: Tx): Promise<void> {
  const at = new Date();
  const entries = postings.filter((p) => p.amount !== 0).map((p) => ({ at, ...p, actor }));
  if (entries.length) await LedgerEntry.create(entries, { session });
}

/** Undoes one entry with an equal and opposite one. Each entry can be reversed once. */
export async function reverse(entryId: string, reason: string, actor: string, session: Tx) {
  const entry = await LedgerEntry.findById(entryId).session(session);
  if (!entry) throw notFound('Entry not found.');
  if (entry.reverses) throw new ApiError(409, 'IS_REVERSAL', 'That entry is already a correction.');
  if (await LedgerEntry.exists({ reverses: entry.id }, { session }))
    throw new ApiError(409, 'ALREADY_REVERSED', 'That entry has already been reversed.');
  await post(
    [
      {
        key: `reverse:${entry.id}`,
        type: 'correction',
        debit: entry.credit,
        credit: entry.debit,
        amount: entry.amount,
        reference: entry.reference,
        orderId: entry.orderId ?? undefined,
        businessId: entry.businessId ?? undefined,
        riderId: entry.riderId ?? undefined,
        accountId: entry.accountId ?? undefined,
        reverses: entry.id,
        simulated: entry.simulated,
        meta: { reason },
      },
    ],
    actor,
    session,
  );
}

const debitNormal = (account: LedgerAccount) => ['asset', 'expense'].includes(LEDGER_ACCOUNTS[account]);

/** Balance in the account's natural direction: positive means "we have", "we owe" or "we earned". */
export async function balance(account: LedgerAccount, match: object = {}, session?: Tx) {
  const side = (column: typeof t.ledgerEntries.debit | typeof t.ledgerEntries.credit) =>
    addUp(t.ledgerEntries.amount, sql`${column} = ${account}`);
  const [sum] = await LedgerEntry.totals<{ debit: number; credit: number }>(
    { debit: side(t.ledgerEntries.debit), credit: side(t.ledgerEntries.credit) },
    { ...match, $or: [{ debit: account }, { credit: account }] },
    undefined,
    session,
  );
  const net = sum!.debit - sum!.credit;
  return debitNormal(account) ? net : 0 - net;
}

/** Every account's balance, and whether the book balances. */
export async function trialBalance(match: object = {}) {
  const found = await rows<{ id: LedgerAccount; debit: number; credit: number }>(sql`
    select account as id, sum(debited) as debit, sum(credited) as credit
    from ${t.ledgerEntries},
      lateral (values (${t.ledgerEntries.debit}, ${t.ledgerEntries.amount}, 0), (${t.ledgerEntries.credit}, 0, ${t.ledgerEntries.amount}))
        as side (account, debited, credited)
    where ${LedgerEntry.where(match)}
    group by 1 order by 1`);
  const accounts = found.map((r) => ({
    account: r.id,
    kind: LEDGER_ACCOUNTS[r.id],
    debit: r.debit,
    credit: r.credit,
    balance: debitNormal(r.id) ? r.debit - r.credit : r.credit - r.debit,
  }));
  const debits = accounts.reduce((n, a) => n + a.debit, 0);
  const credits = accounts.reduce((n, a) => n + a.credit, 0);
  return { accounts, debits, credits, balanced: debits === credits };
}

/** Makes changes to one payee's balance take turns, so two at once can't both spend it. */
export const lockPayee = (id: string, session: Tx) =>
  Counter.updateOne({ id: `payee:${id}` }, { $inc: { value: 1 } }, { upsert: true, session });
