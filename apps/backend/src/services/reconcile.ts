import { formatMoney } from '@kiosk/utilities';
import { Payout, LedgerEntry } from '../models/finance';
import { Order, Rider } from '../models/marketplace';
import { Payment } from '../models/payments';
import { balance, trialBalance } from './ledger';

export interface Mismatch {
  title: string;
  detail: string;
}
const DAY = 86_400_000;

/**
 * Compares the ledger with the orders, payments and payouts it describes. Each entry has two equal sides, so
 * the trial balance alone can't show a missing one: this does. Read only.
 */
export async function reconcile(days = 7, now = new Date()): Promise<Mismatch[]> {
  const since = new Date(now.getTime() - days * DAY);
  const found: Mismatch[] = [];
  const list = (title: string, names: string[]) => {
    if (names.length)
      found.push({
        title: `${names.length} ${title}`,
        detail: names.slice(0, 5).join(', ') + (names.length > 5 ? '…' : ''),
      });
  };

  const trial = await trialBalance();
  if (!trial.balanced)
    found.push({
      title: 'The ledger doesn’t balance',
      detail: `Debits ${formatMoney(trial.debits)}, credits ${formatMoney(trial.credits)}`,
    });

  // Work through what should have been booked, and look for the entry.
  const missing = async (wanted: { name: string; keys: string[] }[]) => {
    const have = new Set(
      (await LedgerEntry.find({ key: { $in: wanted.flatMap((w) => w.keys) } }).select('key')).map(
        (e) => e.key,
      ),
    );
    return wanted.filter((w) => !w.keys.some((k) => have.has(k))).map((w) => w.name);
  };

  const payments = await Payment.find({ status: 'confirmed', verifiedAt: { $gte: since } });
  list(
    'confirmed payments missing from the ledger',
    await missing(
      payments.map((p) => ({
        name: p.mpesaReceipt ?? p.checkoutRequestId,
        keys: p.riderId ? [`cash-in:${p._id}`, `cash-in-extra:${p._id}`] : [`payment:${p._id}`],
      })),
    ),
  );

  const delivered = await Order.find({ status: 'delivered', deliveredAt: { $gte: since } });
  list(
    'delivered orders missing from the ledger',
    await missing(
      delivered
        .filter((o) => o.total + o.credit > 0)
        .map((o) => ({ name: o.number, keys: [`money:${o._id}`, `credit:${o._id}`] })),
    ),
  );

  const paid = await Order.find({
    paymentMethod: { $ne: 'cash' },
    paymentStatus: 'paid',
    total: { $gt: 0 },
    createdAt: { $gte: since },
  });
  const backed = new Set(
    (
      await Payment.distinct('orderId', { orderId: { $in: paid.map((o) => o._id) }, status: 'confirmed' })
    ).map(String),
  );
  list(
    'orders marked paid with no confirmed payment',
    paid.filter((o) => !backed.has(String(o._id))).map((o) => o.number),
  );

  const unsettled = await LedgerEntry.aggregate<{ _id: string; left: number }>([
    { $match: { $or: [{ debit: 'order_clearing' }, { credit: 'order_clearing' }], at: { $gte: since } } },
    {
      $group: {
        _id: '$orderId',
        left: {
          $sum: {
            $cond: [{ $eq: ['$credit', 'order_clearing'] }, '$amount', { $multiply: ['$amount', -1] }],
          },
        },
      },
    },
    { $match: { left: { $ne: 0 } } },
  ]);
  list(
    'orders whose money wasn’t fully shared out',
    (await Order.find({ _id: { $in: unsettled.map((u) => u._id) } }).select('number')).map((o) => o.number),
  );

  const same = (what: string, ledger: number, records: number) => {
    if (ledger !== records)
      found.push({ title: what, detail: `Ledger ${formatMoney(ledger)}, records ${formatMoney(records)}` });
  };
  const [held] = await Rider.aggregate<{ sum: number }>([
    { $group: { _id: null, sum: { $sum: '$cashInHand' } } },
  ]);
  const [cash, transit, waiting] = await Promise.all([
    balance('rider_cash'),
    balance('payouts_in_transit'),
    Payout.aggregate<{ sum: number }>([
      { $match: { status: { $in: ['waiting', 'sending', 'unknown', 'failed'] } } },
      { $group: { _id: null, sum: { $sum: '$net' } } },
    ]),
  ]);
  same('Cash held by riders doesn’t agree', cash, held?.sum ?? 0);
  same('Payouts on their way don’t agree', transit, waiting[0]?.sum ?? 0);
  return found;
}
