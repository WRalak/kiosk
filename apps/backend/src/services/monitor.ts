import { sql } from 'drizzle-orm';
import { addUp } from '../database/model';
import * as t from '../models';
import type { AdminSection, FaultKind, IncidentLevel } from '@kiosk/shared-types';
import type { Role } from '@kiosk/shared-types';
import type { Deps } from '../app';
import { dbReady, isDuplicate } from '../db';
import { Counter } from '../models/commerce';
import { Job } from '../models/delivery';
import { Payout } from '../models/finance';
import { SignInEvent } from '../models/identity';
import { Order } from '../models/marketplace';
import { AppDay, Fault, Incident } from '../models/ops';
import { Payment, Ticket } from '../models/payments';
import { UNMATCHED } from './payouts';
import { COUNTRIES, HOME_COUNTRY } from '@kiosk/shared-types';
import { inCountry } from '../country';
import { openCountries } from './countries';
import { reconcile } from './reconcile';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** What the customer did, not a fault: no money, cancelled, no answer, wrong PIN. */
const THEIR_CHOICE = ['1', '1032', '1037', '2001'];
const REMIND_EVERY = 4 * HOUR;

/** Work that repeats. Each run leaves a mark, so one that has stopped is noticed. */
export const BEATS = {
  payments: { label: 'Payment checks', every: 30_000 },
  money: { label: 'Payout preparation and daily money work', every: MINUTE },
  monitor: { label: 'This monitor', every: MINUTE },
  reconcile: { label: 'Ledger check', every: HOUR },
  messages: { label: 'Messages to many people', every: 30_000 },
} as const;
/** Left by backup.sh and restore.sh in the database they worked on. */
export const MARKS = { backup: 'mark:backup', restore: 'mark:restore' } as const;
export const BACKUP_LATE = 13 * HOUR;
export type Beat = keyof typeof BEATS;
export const beat = (name: Beat, at = Date.now()) =>
  Counter.updateOne({ id: `beat:${name}` }, { $set: { value: at } }, { upsert: true });

export interface Finding {
  key: string;
  level: IncidentLevel;
  title: string;
  detail: string;
  section: AdminSection;
}

const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
/** How the app is doing on people's phones, by version. */
export async function appWeek(now = new Date(), days = 7) {
  const rows = await AppDay.totals<{
    app: Role | null;
    platform: 'android' | 'ios';
    version: string;
    starts: number;
    broke: number;
    timed: number;
    within3s: number;
    requests: number;
    failures: number;
  }>(
    {
      app: sql`${t.appStarts.app}`,
      platform: sql`${t.appStarts.platform}`,
      version: sql`${t.appStarts.version}`,
      starts: addUp(t.appStarts.starts),
      broke: addUp(t.appStarts.broke),
      timed: addUp(t.appStarts.timed),
      within3s: addUp(t.appStarts.within3s),
      requests: addUp(t.appStarts.requests),
      failures: addUp(t.appStarts.failures),
    },
    { day: { $gte: new Date(now.getTime() - days * 24 * HOUR) } },
    sql`group by 1, 2, 3 order by 4 desc limit 20`,
  );
  return rows.map((r) => ({
    app: r.app,
    platform: r.platform,
    version: r.version,
    starts: r.starts,
    withoutCrash: share(r.starts - r.broke, r.starts),
    startedIn3s: share(r.within3s, r.timed),
    failedRequests: share(r.failures, r.requests),
  }));
}
/** Fewer than this many starts say nothing about a version. */
const ENOUGH_STARTS = 200;
const CRASH_FREE = 99.5;

/** Looks in each open country. What is the same everywhere, such as SMS trouble, is reported once. */
async function everywhere<T extends { title: string; detail: string; key?: string }>(
  look: () => Promise<T[]>,
): Promise<T[]> {
  const found: T[] = [];
  for (const country of await openCountries())
    for (const p of await inCountry(country, look))
      if (country === HOME_COUNTRY) found.push(p);
      else if (!found.some((f) => f.key === p.key && f.detail === p.detail))
        found.push({
          ...p,
          title: `${COUNTRIES[country].name}: ${p.title}`,
          ...(p.key && { key: `${country}:${p.key}` }),
        });
  return found;
}

/** Everything wrong right now. Read only. */
export async function findProblems(now = new Date()): Promise<Finding[]> {
  const since = (ms: number) => new Date(now.getTime() - ms);
  const before = (ms: number) => ({ $lt: since(ms) });
  const faults = (kind: FaultKind, ms: number) => Fault.count({ kind, at: { $gte: since(ms) } });
  const real = { simulated: false };
  const live = { review: false };
  const payable = { $or: [{ paymentMethod: 'cash' as const }, { paymentStatus: 'paid' as const }] };
  const [
    server,
    sms,
    push,
    mpesa,
    money,
    job,
    app,
    screen,
    asked,
    finished,
    stuck,
    unmatched,
    lateBusiness,
    lateRiders,
    waitingPayouts,
    codes,
    used,
    refused,
    ignored,
    noRider,
    notCollected,
    slow,
    beats,
    apps,
    sos,
    backup,
  ] = await Promise.all([
    faults('server', 15 * MINUTE),
    faults('sms', 15 * MINUTE),
    faults('push', HOUR),
    faults('mpesa', 15 * MINUTE),
    faults('money', 24 * HOUR),
    faults('job', HOUR),
    faults('app', HOUR),
    faults('console', HOUR),
    Payment.count({ ...real, status: { $ne: 'pending' }, updatedAt: { $gte: since(30 * MINUTE) } }),
    Payment.count({
      ...real,
      updatedAt: { $gte: since(30 * MINUTE) },
      $or: [{ status: 'expired' }, { status: 'failed', resultCode: { $nin: THEIR_CHOICE } }],
    }),
    Payment.count({ ...real, status: 'pending', createdAt: before(15 * MINUTE) }),
    Payment.count({ ...UNMATCHED, createdAt: before(HOUR) }),
    Payout.count({ payeeType: 'business', status: { $in: ['failed', 'unknown'] } }),
    Payout.count({ payeeType: { $ne: 'business' }, status: { $in: ['failed', 'unknown'] } }),
    Payout.count({ status: 'waiting', createdAt: before(24 * HOUR) }),
    SignInEvent.count({ kind: 'sent', at: { $gte: since(HOUR), $lt: since(5 * MINUTE) } }),
    SignInEvent.count({ kind: 'verified', at: { $gte: since(HOUR) } }),
    SignInEvent.count({ kind: 'refused', at: { $gte: since(HOUR) } }),
    Order.count({
      ...live,
      ...payable,
      status: 'pending',
      updatedAt: { $gte: since(24 * HOUR), $lt: since(15 * MINUTE) },
      scheduledFor: { $exists: false },
    }),
    Job.count({ ...live, status: 'offered', createdAt: before(15 * MINUTE) }),
    Job.count({ ...live, status: 'accepted', acceptedAt: before(45 * MINUTE) }),
    Order.count({ ...live, status: 'on_the_way', updatedAt: before(3 * HOUR) }),
    // The monitor's own marks are for the console: it can't notice that it has stopped itself.
    Counter.find({ id: { $in: ['beat:payments', 'beat:money', 'beat:messages'] } }),
    appWeek(now, 2),
    Ticket.count({ kind: 'safety', status: 'open' }),
    Counter.findById(MARKS.backup),
  ]);

  const out: Finding[] = [];
  const add = (yes: boolean, finding: Finding) => void (yes && out.push(finding));
  const n = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

  const shaky = apps.find((a) => a.starts >= ENOUGH_STARTS && (a.withoutCrash ?? 100) < CRASH_FREE);
  add(Boolean(shaky), {
    key: 'app-crashes',
    level: 'warning',
    title: 'The app is closing on people',
    detail: `${shaky?.platform} ${shaky?.version}: ${shaky?.withoutCrash}% of ${shaky?.starts} uses ended well. The aim is ${CRASH_FREE}%`,
    section: 'health',
  });
  add(sos > 0, {
    key: 'sos',
    level: 'critical',
    title: 'A rider asked for help',
    detail: `${n(sos, 'request is', 'requests are')} open. Call them now, then close it in Support`,
    section: 'support',
  });
  add(Boolean(backup) && now.getTime() - backup!.value > BACKUP_LATE, {
    key: 'backup',
    level: 'critical',
    title: 'Backups have stopped',
    detail: 'The last one is over 13 hours old. They should run every 6',
    section: 'health',
  });
  add(money > 0, {
    key: 'money',
    level: 'critical',
    title: 'A payment provider reported something that doesn’t add up',
    detail: `${n(money, 'case', 'cases')} in 24 hours. Compare with the provider’s statement before approving payouts`,
    section: 'transactions',
  });
  add(mpesa >= 3, {
    key: 'mpesa',
    level: 'critical',
    title: 'M-Pesa prompts aren’t going out',
    detail: `${mpesa} failed in 15 minutes`,
    section: 'transactions',
  });
  add(asked >= 5 && finished * 2 >= asked, {
    key: 'payments-failing',
    level: 'critical',
    title: 'M-Pesa payments are failing',
    detail: `${finished} of ${asked} in 30 minutes, not counting ones the customer cancelled`,
    section: 'transactions',
  });
  add(stuck > 0, {
    key: 'payments-stuck',
    level: 'critical',
    title: 'Payments are stuck',
    detail: `${n(stuck, 'payment has', 'payments have')} waited over 15 minutes for an answer`,
    section: 'transactions',
  });
  add(unmatched > 0, {
    key: 'unmatched',
    level: 'warning',
    title: 'Money arrived that matches no order',
    detail: n(unmatched, 'payment to match or send back', 'payments to match or send back'),
    section: 'transactions',
  });
  add(lateBusiness > 0, {
    key: 'payouts-business',
    level: 'critical',
    title: 'Business settlements failed',
    detail: `${n(lateBusiness, 'needs', 'need')} a person. Never pay an unknown one again before checking`,
    section: 'payouts',
  });
  add(lateRiders > 0, {
    key: 'payouts-rider',
    level: 'critical',
    title: 'Rider payouts or refunds failed',
    detail: `${n(lateRiders, 'needs', 'need')} a person. Never pay an unknown one again before checking`,
    section: 'payouts',
  });
  add(waitingPayouts > 0, {
    key: 'payouts-waiting',
    level: 'warning',
    title: 'Payouts are waiting for approval',
    detail: `${n(waitingPayouts, 'has', 'have')} waited over 24 hours`,
    section: 'payouts',
  });
  add(sms >= 3, {
    key: 'sms',
    level: 'critical',
    title: 'SMS messages are failing',
    detail: `${sms} in 15 minutes. People may not be able to sign in. Check Africa’s Talking credit`,
    section: 'health',
  });
  add(codes >= 20 && used < codes * 0.3, {
    key: 'codes-unused',
    level: 'critical',
    title: 'Sign-in codes aren’t being used',
    detail: `${used} of ${codes} in an hour. They may not be arriving, or someone is wasting SMS credit`,
    section: 'health',
  });
  add(refused >= 10, {
    key: 'sign-ins',
    level: 'warning',
    title: 'Someone may be attacking sign-in',
    detail: `${refused} attempts refused in an hour. The audit log says why`,
    section: 'audit',
  });
  add(server >= 5, {
    key: 'server',
    level: 'critical',
    title: 'The API is failing',
    detail: `${server} errors in 15 minutes. Orders may not be going through`,
    section: 'health',
  });
  add(job > 0, {
    key: 'job',
    level: 'critical',
    title: 'Background work is failing',
    detail: `${n(job, 'error', 'errors')} in an hour`,
    section: 'health',
  });
  add(push >= 10, {
    key: 'push',
    level: 'warning',
    title: 'Notifications are failing',
    detail: `${push} in an hour. Shops and riders may miss orders`,
    section: 'health',
  });
  add(app >= 10, {
    key: 'app',
    level: 'warning',
    title: 'The mobile app is crashing',
    detail: `${app} reports in an hour`,
    section: 'health',
  });
  add(screen >= 5, {
    key: 'console',
    level: 'warning',
    title: 'The console is failing',
    detail: `${screen} errors in an hour`,
    section: 'health',
  });
  add(ignored > 0, {
    key: 'not-accepted',
    level: 'warning',
    title: 'Shops aren’t answering orders',
    detail: `${n(ignored, 'order has', 'orders have')} waited over 15 minutes. Call the shop`,
    section: 'orders',
  });
  add(noRider > 0, {
    key: 'no-rider',
    level: 'critical',
    title: 'Orders have no rider',
    detail: `${n(noRider, 'delivery has', 'deliveries have')} waited over 15 minutes. Call riders who are online`,
    section: 'orders',
  });
  add(notCollected > 0, {
    key: 'not-collected',
    level: 'critical',
    title: 'Riders haven’t collected their orders',
    detail: `${n(notCollected, 'trip was', 'trips were')} accepted over 45 minutes ago. Call the rider, or open the order and find another`,
    section: 'orders',
  });
  add(slow > 0, {
    key: 'slow',
    level: 'warning',
    title: 'Deliveries are taking too long',
    detail: `${n(slow, 'order has', 'orders have')} been on the way for over 3 hours`,
    section: 'orders',
  });
  for (const row of beats) {
    const known = BEATS[row.id.slice(5) as Beat];
    add(known !== undefined && now.getTime() - row.value > known.every * 3 + 5 * MINUTE, {
      key: row.id,
      level: 'critical',
      title: `${known?.label} has stopped`,
      detail: 'Restart the API, and check the log for why',
      section: 'health',
    });
  }
  return out;
}

/** Tells the people on call. A channel that fails must not stop the others. */
async function tell(deps: Deps, text: string, urgent: boolean): Promise<void> {
  const { ALERT_WEBHOOK_URL, ALERT_PHONES, KIOSK_ENV } = deps.env;
  const message = `KIOSK${KIOSK_ENV === 'production' ? '' : ` ${KIOSK_ENV}`}: ${text}`;
  const jobs: Promise<unknown>[] = [];
  if (ALERT_WEBHOOK_URL)
    jobs.push(
      deps
        .http(ALERT_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message }),
          signal: AbortSignal.timeout(10_000),
        })
        .then((res) => {
          if (!res.ok) throw new Error(`Alert webhook answered ${res.status}`);
        }),
    );
  if (urgent) jobs.push(...ALERT_PHONES.map((phone) => deps.sms.send(phone, message.slice(0, 300))));
  for (const done of await Promise.allSettled(jobs))
    // Logged only: recording it as a failure could raise another alert.
    if (done.status === 'rejected')
      deps.logger.error({ err: done.reason as unknown }, 'Could not send an alert');
}

let ledgerProblems: Finding[] = [];
/** Heavier than the other checks, so hourly. */
async function checkLedger(now: Date): Promise<void> {
  const last = await Counter.findById('beat:reconcile');
  if (last && now.getTime() - last.value < HOUR) return;
  ledgerProblems = (await everywhere(() => reconcile(7, now))).map((m, i) => ({
    key: `ledger-${i}`,
    level: 'critical' as const,
    title: m.title,
    detail: `${m.detail}. Stop approving payouts until it is explained`,
    section: 'finance' as const,
  }));
  if (ledgerProblems.length)
    await Counter.updateOne(
      { id: 'ledger-problems' },
      { $set: { value: ledgerProblems.length } },
      { upsert: true },
    );
  else await Counter.deleteOne({ id: 'ledger-problems' });
  await beat('reconcile', now.getTime());
}

/** Opens, updates and closes incidents, and tells people once about each. */
export async function runMonitor(deps: Deps, now = new Date()): Promise<void> {
  // One server at a time.
  const minute = Math.floor(now.getTime() / MINUTE);
  const mine = await Counter.updateOne(
    { id: 'monitor-turn', value: { $lt: minute } },
    { $set: { value: minute } },
    { upsert: true },
  ).catch((err: { code?: number }) => {
    if (isDuplicate(err)) return null;
    throw err;
  });
  if (!mine || (!mine.matchedCount && !mine.upsertedCount)) return;

  await checkLedger(now);
  const problems = [...(await everywhere(() => findProblems(now))), ...ledgerProblems];
  for (const p of problems) {
    const incident = await Incident.findOneAndUpdate(
      { key: p.key, open: true },
      {
        $set: { level: p.level, title: p.title, detail: p.detail, section: p.section },
        $setOnInsert: { openedAt: now },
      },
      { upsert: true },
    ).orFail();
    const due =
      !incident.toldAt ||
      (p.level === 'critical' && now.getTime() - incident.toldAt.getTime() >= REMIND_EVERY);
    if (!due) continue;
    await Incident.updateOne({ id: incident.id }, { $set: { toldAt: now } });
    await tell(deps, `${incident.toldAt ? 'Still: ' : ''}${p.title}. ${p.detail}.`, p.level === 'critical');
  }
  const over = await Incident.find({ open: true, key: { $nin: problems.map((p) => p.key) } });
  for (const incident of over) {
    await Incident.updateOne({ id: incident.id }, { $set: { open: false, closedAt: now } });
    await tell(deps, `Over: ${incident.title}.`, false);
  }
  await beat('monitor', now.getTime());
}

/** An outside service expects this every minute, and raises the alarm itself if the API or database is down. */
async function heartbeat(deps: Deps): Promise<void> {
  const url = deps.env.HEARTBEAT_URL;
  if (url && (await dbReady())) await deps.http(url, { signal: AbortSignal.timeout(10_000) });
}

export function scheduleMonitor(deps: Deps): NodeJS.Timeout {
  let running = false;
  return setInterval(() => {
    heartbeat(deps).catch((err: unknown) => deps.logger.warn({ err }, 'Heartbeat failed'));
    if (running) return;
    running = true;
    runMonitor(deps)
      .catch((err: unknown) => deps.report('job', err, { message: 'Monitor failed' }))
      .finally(() => (running = false));
  }, MINUTE).unref();
}
