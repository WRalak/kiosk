import { kenyaMinutes } from '@kiosk/utilities';
import type { Deps } from '../app';
import { Counter } from '../models/commerce';
import { settleCampaigns, renewSubscriptions } from './growth';
import { configAt } from './config';
import { markStuck, prepareBatch } from './payouts';
import { expirePoints } from './rewards';
import { beat } from './monitor';

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** True for one server only, once per name. */
async function claim(name: string): Promise<boolean> {
  const { upsertedCount } = await Counter.updateOne(
    { _id: `ran:${name}` },
    { $setOnInsert: { value: 1 } },
    { upsert: true },
  );
  return upsertedCount === 1;
}

/** Prepares payouts on schedule, for a person to approve, and does the daily clean-up. */
export async function runMoneyJobs(deps: Deps, now = new Date()): Promise<void> {
  const config = await configAt('settlements', now);
  const kenya = new Date(now.getTime() + 3 * 3_600_000);
  const day = kenya.toISOString().slice(0, 10);
  const time = kenyaMinutes(now);
  if (config.automatic) {
    if (time >= minutes(config.riderTime) && (await claim(`rider-payouts:${day}`)))
      deps.logger.info(
        { count: (await prepareBatch('rider', 'system:schedule')).length },
        'Rider payouts ready',
      );
    if (
      kenya.getUTCDay() === config.businessDay &&
      time >= minutes(config.businessTime) &&
      (await claim(`business-payouts:${day}`))
    )
      deps.logger.info(
        { count: (await prepareBatch('business', 'system:schedule')).length },
        'Business payouts ready',
      );
  }
  await markStuck();
  await expirePoints(now);
  await settleCampaigns(now);
  await renewSubscriptions(now);
}

export function scheduleMoney(deps: Deps): NodeJS.Timeout {
  let running = false;
  return setInterval(() => {
    if (running) return;
    running = true;
    runMoneyJobs(deps)
      .then(() => beat('money'))
      .catch((err: unknown) => deps.report('job', err, { message: 'Scheduled money work failed' }))
      .finally(() => (running = false));
  }, 60_000).unref();
}
