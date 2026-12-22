import type { ClientSession, Types } from 'mongoose';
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
  orderId?: Types.ObjectId | undefined;
  businessId?: Types.ObjectId | undefined;
  riderId?: Types.ObjectId | undefined;
  accountId?: Types.ObjectId | undefined;
  reverses?: Types.ObjectId | undefined;
  simulated?: boolean | undefined;
  meta?: object | undefined;
  /** Only for costs paid before they were recorded. */
  at?: Date;
}

/**
 * The only way money is recorded. It always runs inside the transaction that makes the change, and a
 * repeated key aborts that transaction. Zero amounts are skipped.
 */
export async function post(postings: Posting[], actor: string, session: ClientSession): Promise<void> {
  const at = new Date();
  const rows = postings.filter((p) => p.amount !== 0).map((p) => ({ at, ...p, actor }));
  if (rows.length) await LedgerEntry.create(rows, { session, ordered: true });
}

/** Undoes one entry with an equal and opposite one. Each entry can be reversed once. */
export async function reverse(
  entryId: Types.ObjectId,
  reason: string,
  actor: string,
  session: ClientSession,
) {
  const entry = await LedgerEntry.findById(entryId).session(session);
  if (!entry) throw notFound('Entry not found.');
  if (entry.reverses) throw new ApiError(409, 'IS_REVERSAL', 'That entry is already a correction.');
  if (await LedgerEntry.exists({ reverses: entry._id }).session(session))
    throw new ApiError(409, 'ALREADY_REVERSED', 'That entry has already been reversed.');
  await post(
    [
      {
        key: `reverse:${entry._id}`,
        type: 'correction',
        debit: entry.credit,
        credit: entry.debit,
        amount: entry.amount,
        reference: entry.reference,
        orderId: entry.orderId ?? undefined,
        businessId: entry.businessId ?? undefined,
        riderId: entry.riderId ?? undefined,
        accountId: entry.accountId ?? undefined,
        reverses: entry._id,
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
export async function balance(account: LedgerAccount, match: object = {}, session?: ClientSession) {
  const query = LedgerEntry.aggregate<{ debit: number; credit: number }>([
    { $match: { ...match, $or: [{ debit: account }, { credit: account }] } },
    {
      $group: {
        _id: null,
        debit: { $sum: { $cond: [{ $eq: ['$debit', account] }, '$amount', 0] } },
        credit: { $sum: { $cond: [{ $eq: ['$credit', account] }, '$amount', 0] } },
      },
    },
  ]);
  if (session) query.session(session);
  const [sum] = await query;
  const net = (sum?.debit ?? 0) - (sum?.credit ?? 0);
  return debitNormal(account) ? net : 0 - net;
}

/** Every account's balance, and whether the book balances. */
export async function trialBalance(match: object = {}) {
  const rows = await LedgerEntry.aggregate<{ _id: LedgerAccount; debit: number; credit: number }>([
    { $match: match },
    {
      $project: {
        sides: [
          { account: '$debit', debit: '$amount', credit: 0 },
          { account: '$credit', debit: 0, credit: '$amount' },
        ],
      },
    },
    { $unwind: '$sides' },
    { $group: { _id: '$sides.account', debit: { $sum: '$sides.debit' }, credit: { $sum: '$sides.credit' } } },
    { $sort: { _id: 1 } },
  ]);
  const accounts = rows.map((r) => ({
    account: r._id,
    kind: LEDGER_ACCOUNTS[r._id],
    debit: r.debit,
    credit: r.credit,
    balance: debitNormal(r._id) ? r.debit - r.credit : r.credit - r.debit,
  }));
  const debits = accounts.reduce((n, a) => n + a.debit, 0);
  const credits = accounts.reduce((n, a) => n + a.credit, 0);
  return { accounts, debits, credits, balanced: debits === credits };
}

/** Makes changes to one payee's balance take turns, so two at once can't both spend it. */
export const lockPayee = (id: Types.ObjectId, session: ClientSession) =>
  Counter.updateOne({ _id: `payee:${id}` }, { $inc: { value: 1 } }, { upsert: true, session });
