import { sql } from 'drizzle-orm';
import { sweepExpired } from '../database/model';
import type { Deps } from '../app';
import { acrossCountries } from '../country';
import { dropOldDrafts, forgetRegistrations } from './registration-record';
import { Contact, Purge } from '../models/care';
import { RiskEvent } from '../models/recipients';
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
  for (const { id: accountId } of due) {
    for (const { id, key } of await Upload.find({ accountId, purpose: { $ne: 'product' } })) {
      await storage.remove(key);
      await Upload.deleteOne({ id });
    }
    await Rider.updateOne(
      { accountId },
      { $set: { documents: [] }, $unset: { plate: 1, lastLocation: 1, emergency: 1, payPhone: 1 } },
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
          // The people they ordered for, and the links those people had.
          'recipient.name': 1,
          'recipient.phone': 1,
          'recipient.altPhone': 1,
          'recipient.message': 1,
          'recipient.phoneHash': 1,
          recipientLinkHash: 1,
        },
        // Their measurements, on anything that was made for them.
        $set: {
          items: sql`(select coalesce(jsonb_agg(i - 'measurements' order by n), '[]'::jsonb) from jsonb_array_elements(items) with ordinality x(i, n))`,
        },
      },
    );
    await RiskEvent.updateMany({ accountId }, { $unset: { phoneHash: 1, note: 1 } });
    await Contact.deleteMany({ accountId });
    await forgetRegistrations(accountId);
    const owned = await Staff.distinct('businessId', { accountId, staffRole: 'owner' });
    await Business.updateMany(
      { id: { $in: owned } },
      { $set: { documents: [], landmark: 'Removed' }, $unset: { location: 1 } },
    );
    await Account.updateOne({ id: accountId }, { $set: { 'deletion.purgedAt': now } });
  }
  await dropOldDrafts({ storage }, now);
  return due.length;
}

/** The hourly clean-up, on demand. */
export async function purgeNow(deps: Deps): Promise<{ accounts: number; expired: number }> {
  const done = {
    accounts: await acrossCountries(() => purgeDeletedAccounts(deps)),
    expired: await sweepExpired(),
  };
  await Purge.create(done);
  return done;
}

export const PURGE_EVERY = 3_600_000;
export function schedulePurge(deps: Deps): NodeJS.Timeout {
  const { logger, report } = deps;
  const run = async () => {
    const [accounts, expired] = await Promise.allSettled([
      acrossCountries(() => purgeDeletedAccounts(deps)),
      sweepExpired(),
    ]);
    for (const done of [accounts, expired])
      if (done.status === 'rejected') await report('job', done.reason, { message: 'Purge failed' });
    if (accounts.status === 'fulfilled' && expired.status === 'fulfilled')
      await Purge.create({ accounts: accounts.value, expired: expired.value }).catch((err: unknown) =>
        report('job', err, { message: 'Purge log failed' }),
      );
    if (accounts.status === 'fulfilled' && accounts.value)
      logger.info({ count: accounts.value }, 'Purged deleted accounts');
  };
  void run();
  return setInterval(() => void run(), PURGE_EVERY).unref();
}
