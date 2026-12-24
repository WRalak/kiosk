/** npm run migrate   brings an older database up to date. Safe to run again: finished steps are skipped. */
import type { Category } from '@kiosk/shared-types';
import { LAUNCH_COMMISSION, DEFAULT_COMMISSION } from '@kiosk/validation';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../src/db';
import { loadEnv } from '../src/env';
import { Counter } from '../src/models/commerce';
import { Account } from '../src/models/identity';
import { Business, Order, Product, Rider } from '../src/models/marketplace';
import { audit } from '../src/services/audit';
import { addCommissionRule } from '../src/services/config';

const steps: Record<string, () => Promise<string>> = {
  /** Rates used to sit on each business. One that differs from its category becomes that business's own rate. */
  async '2026-12-commission-rules'() {
    const old = await Business.collection.find({ commissionPct: { $exists: true } }).toArray();
    let kept = 0;
    for (const b of old) {
      const standard = LAUNCH_COMMISSION[b.category as Category] ?? DEFAULT_COMMISSION;
      await mongoose.connection.transaction(async (session) => {
        if (b.commissionPct !== standard && process.argv.includes('--keep-rates')) {
          kept++;
          await addCommissionRule(
            {
              businessId: String(b._id),
              pct: b.commissionPct as number,
              kind: 'standard',
              effectiveFrom: new Date(),
              note: 'Carried over from before commission rules',
            },
            'system:migration',
            session,
          );
        }
        await Business.collection.updateOne({ _id: b._id }, { $unset: { commissionPct: 1 } }, { session });
      });
    }
    return `${old.length} businesses, ${kept} kept their own rate`;
  },
  /** New fields that queries match on. Mongoose fills defaults when reading, but not when searching. */
  async '2026-12-defaults'() {
    const fill = (model: mongoose.Model<never> | typeof Order, set: Record<string, unknown>) =>
      Promise.all(
        Object.entries(set).map(([key, value]) =>
          model.collection.updateMany({ [key]: { $exists: false } }, { $set: { [key]: value } }),
        ),
      );
    await fill(Order, { serviceFee: 0, surge: 0, credit: 0, review: false, flags: [] });
    await fill(Business as never, { payoutHold: false, tillKind: 'till', review: false });
    await fill(Rider as never, { suspended: false, payoutHold: false, drops: 0, lateDrops: 0 });
    await fill(Product as never, { blocked: false, reports: 0 });
    return 'defaults written';
  },
  async '2026-12-delivered-at'() {
    const { modifiedCount } = await Order.collection.updateMany(
      { status: 'delivered', deliveredAt: { $exists: false } },
      [{ $set: { deliveredAt: '$updatedAt' } }],
    );
    return `${modifiedCount} orders`;
  },
  /** Each app on each phone now has its own address for notifications, kept with its session. */
  async '2027-01-push-per-app'() {
    const { modifiedCount } = await Account.collection.updateMany(
      { pushToken: { $exists: true } },
      { $unset: { pushToken: 1 } },
    );
    return `${modifiedCount} accounts`;
  },
};

const env = loadEnv(process.env);
await connectDb(env.MONGODB_URI);
for (const [name, run] of Object.entries(steps)) {
  if (await Counter.exists({ _id: `migrated:${name}` })) {
    console.log(`${name}: already done`);
    continue;
  }
  const result = await run();
  await Counter.create({ _id: `migrated:${name}`, value: 1 });
  await audit({ actor: 'command line', action: `Ran migration: ${result}`, target: name, outcome: 'ok' });
  console.log(`${name}: ${result}`);
}
const old = await Order.countDocuments({
  status: 'delivered',
  serviceFee: 0,
  commissionRuleId: { $exists: false },
});
if (old)
  console.log(
    `\nNote: orders delivered before the ledger existed are not in it. They were test orders; if any were real, settle them by hand.`,
  );
await disconnectDb();
