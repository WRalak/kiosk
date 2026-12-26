import { localMinutes, localTime } from '@kiosk/utilities';
import type { Deps } from '../app';
import { Counter } from '../models/commerce';
import { settleCampaigns, renewSubscriptions } from './growth';
import { ownKey } from '../country';
import { inEachCountry } from './countries';
import { configAt } from './config';
import { markStuck, prepareBatch } from './payouts';
import { expirePoints } from './rewards';
import { expireLicences } from './restricted';
import { beat } from './monitor';
import { assess } from './risk';

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** True for one server only, once per name. */
async function claim(name: string): Promise<boolean> {
  const { upsertedCount } = await Counter.updateOne(
    { id: ownKey(`ran:${name}`) },
    { $setOnInsert: { value: 1 } },
    { upsert: true },
  );
  return upsertedCount === 1;
}

/** Prepares payouts on schedule, for a person to approve, and does the daily clean-up. */
export async function runMoneyJobs(deps: Deps, now = new Date()): Promise<void> {
  const config = await configAt('settlements', now);
  const there = localTime(now);
  const day = there.toISOString().slice(0, 10);
  const time = localMinutes(now);
  if (config.automatic) {
    if (time >= minutes(config.riderTime) && (await claim(`rider-payouts:${day}`)))
      deps.logger.info(
        { count: (await prepareBatch('rider', 'system:schedule')).length },
        'Rider payouts ready',
      );
    if (
      there.getUTCDay() === config.businessDay &&
      time >= minutes(config.businessTime) &&
      (await claim(`business-payouts:${day}`))
    )
      deps.logger.info(
        { count: (await prepareBatch('business', 'system:schedule')).length },
        'Business payouts ready',
      );
  }
  await expireLicences(deps, claim, now);
  if (await claim(`risk:${now.toISOString().slice(0, 13)}`)) await assess(deps, now);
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
    inEachCountry(() => runMoneyJobs(deps))
      .then(() => beat('money'))
      .catch((err: unknown) => deps.report('job', err, { message: 'Scheduled money work failed' }))
      .finally(() => (running = false));
  }, 60_000).unref();
}
