import type { Deps } from '../app';
import { acrossCountries } from '../country';
import { Upload } from '../models/delivery';
import { Account } from '../models/identity';
import { Business, Order, Rider, Staff } from '../models/marketplace';

/**
 * Removes what is left of deleted accounts once their 30 days are up. Name, email, phone, sessions and
 * roles went at deletion. Till, KRA PIN, orders and payments stay: they are payment and tax records.
 */
export async function purgeDeletedAccounts(
  { storage }: Pick<Deps, 'storage'>,
  now = new Date(),
): Promise<number> {
  const due = await Account.find({
    'deletion.purgeAfter': { $lte: now },
    'deletion.purgedAt': { $exists: false },
  }).limit(100);
  for (const { _id: accountId } of due) {
    for (const { _id, key } of await Upload.find({ accountId, purpose: { $ne: 'product' } })) {
      await storage.remove(key);
      await Upload.deleteOne({ _id });
    }
    await Rider.updateOne(
      { accountId },
      { $set: { documents: [] }, $unset: { plate: 1, lastLocation: 1, emergency: 1 } },
    );
    await Order.updateMany(
      { customerId: accountId },
      {
        $unset: {
          'address.landmark': 1,
          'address.building': 1,
          'address.street': 1,
          'address.house': 1,
          'address.directions': 1,
          'address.phone': 1,
          'address.location': 1,
          instructions: 1,
        },
      },
    );
    const owned = await Staff.distinct('businessId', { accountId, staffRole: 'owner' });
    await Business.updateMany(
      { _id: { $in: owned } },
      { $set: { documents: [], landmark: 'Removed' }, $unset: { location: 1 } },
    );
    await Account.updateOne({ _id: accountId }, { $set: { 'deletion.purgedAt': now } });
  }
  return due.length;
}

export function schedulePurge(deps: Deps): NodeJS.Timeout {
  const { logger, report } = deps;
  const run = () =>
    acrossCountries(() => purgeDeletedAccounts(deps)).then(
      (count) => count && logger.info({ count }, 'Purged deleted accounts'),
      (err: unknown) => report('job', err, { message: 'Purge failed' }),
    );
  void run();
  return setInterval(() => void run(), 3_600_000).unref();
}
