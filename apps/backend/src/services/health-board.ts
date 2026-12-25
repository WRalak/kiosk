import type { AdminHealth } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import type { Deps } from '../app';
import { dbReady } from '../db';
import * as t from '../models';
import { Counter } from '../models/commerce';
import { Fault } from '../models/ops';
import { Payment } from '../models/payments';
import { serviceStates } from '../env';
import { REAL } from './finance';
import { machineNow } from './machine';
import { answersLately } from './metrics';
import { BACKUP_LATE, BEATS, MARKS, type Beat } from './monitor';

const HOUR = 3_600_000;
type Line = AdminHealth['board'][number];
const ago = (ms: number) =>
  ms < HOUR ? `${Math.round(ms / 60_000)} min ago` : `${Math.round((ms / HOUR) * 10) / 10} h ago`;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One line for each part. `off` means there is nothing to measure, and says why: it never means that all is well. */
export async function healthBoard(
  deps: Deps,
  seen: {
    beats: { id: string; value: number }[];
    apps: AdminHealth['apps'];
  },
): Promise<Line[]> {
  const now = Date.now();
  const day = { $gte: new Date(now - 24 * HOUR) };
  const from = performance.now();
  const up = await dbReady();
  const ms = Math.round((performance.now() - from) * 10) / 10;
  const [machine, faults, [payments], waiting, backup] = await Promise.all([
    machineNow(),
    Fault.totals<{ kind: string; n: number }>(
      { kind: sql`${t.faults.kind}`, n: sql`count(*)` },
      { at: day },
      sql`group by 1`,
    ),
    Payment.totals<{ answered: number; failed: number; last: Date | null }>(
      {
        answered: sql`count(*) filter (where ${t.payments.rawCallback} is not null)`,
        failed: sql`count(*) filter (where ${t.payments.status} in ('failed', 'expired'))`,
        last: sql`max(${t.payments.verifiedAt})`,
      },
      { ...REAL, method: 'mpesa', createdAt: day },
    ),
    // KIOSK asks the provider itself after 2 minutes, so one older than 5 has had no answer either way.
    Payment.count({ ...REAL, status: 'pending', createdAt: { $lt: new Date(now - 5 * 60_000) } }),
    Counter.findById(MARKS.backup),
  ]);
  const faulty = (...kinds: string[]) =>
    faults.filter((f) => kinds.includes(f.kind)).reduce((sum, f) => sum + f.n, 0);
  const answers = answersLately();
  const share = answers.requests ? (answers.errors / answers.requests) * 100 : 0;
  const late = Object.entries(BEATS).filter(([key, { every }]) => {
    const last = seen.beats.find((b) => b.id === `beat:${key as Beat}`)?.value;
    return now - (last ?? now - process.uptime() * 1000) > every * 3 + 5 * 60_000;
  });
  const services = serviceStates(deps.env);
  const service = (word: string) => services.find((s) => s.label.startsWith(word));
  const sms = service('SMS')?.state === 'set';
  const daraja = service('M-Pesa payments')?.state === 'set';
  const crashed = seen.apps.filter((a) => a.starts >= 200 && (a.withoutCrash ?? 100) < 99.5);
  const full = [machine.memoryUsed, machine.processor, machine.diskUsed].some((n) => (n ?? 0) >= 90);
  const pct = (name: string, n: number | null) => `${name} ${n === null ? 'not measured' : `${n}%`}`;
  const [m, notices] = [faulty('mpesa'), faulty('sms', 'push')];
  return [
    {
      name: 'API',
      state: answers.errors >= 5 && share >= 2 ? 'warning' : 'ok',
      detail: `Answering${answers.half === null ? '' : `, half of requests within ${answers.half} ms`}`,
    },
    {
      name: 'Database',
      state: !up ? 'down' : ms > 250 ? 'warning' : 'ok',
      detail: up ? `PostgreSQL answered in ${ms} ms` : 'PostgreSQL didn’t answer',
    },
    { name: 'Redis', state: 'off', detail: 'KIOSK doesn’t use Redis. PostgreSQL does that work' },
    {
      name: 'M-Pesa',
      state: !daraja ? 'off' : m ? 'warning' : 'ok',
      detail: !daraja
        ? 'Not set up here, so only test payments work'
        : `${m ? `${many(m, 'error')} in 24 hours` : 'No errors in 24 hours'}. ${payments!.last ? `Last payment ${ago(now - payments!.last.getTime())}` : 'No payment in 24 hours'}`,
    },
    {
      name: 'M-Pesa callbacks',
      state: waiting ? 'warning' : daraja ? 'ok' : 'off',
      detail: waiting
        ? `${many(waiting, 'payment')} without an answer for over 5 minutes`
        : daraja
          ? `${many(payments!.answered, 'callback')} in 24 hours, and none is waiting`
          : 'Nothing to answer until M-Pesa is set up',
    },
    {
      name: 'Background jobs',
      state: late.length ? 'down' : 'ok',
      detail: late.length ? `Stopped: ${late.map(([, b]) => b.label).join(', ')}` : 'All running',
    },
    {
      name: 'Notifications',
      state: notices ? 'warning' : sms ? 'ok' : 'off',
      detail: notices
        ? `${notices} failed to send in 24 hours`
        : sms
          ? 'None failed in 24 hours'
          : 'No SMS service is set up here. No push message failed in 24 hours',
    },
    {
      name: 'Mobile apps',
      state: !seen.apps.length ? 'off' : crashed.length ? 'warning' : 'ok',
      detail: !seen.apps.length
        ? 'No phone has reported yet'
        : crashed.length
          ? `Version ${crashed[0]!.version} closes on people`
          : `${many(new Set(seen.apps.map((a) => a.version)).size, 'version')} in use`,
    },
    {
      name: 'Server',
      state: full ? 'warning' : 'ok',
      detail: [
        pct('Memory', machine.memoryUsed),
        pct('processor', machine.processor),
        pct('disk', machine.diskUsed),
      ].join(', '),
    },
    {
      name: 'Errors',
      state: share >= 2 ? 'warning' : 'ok',
      detail: answers.requests
        ? `${Math.round(share * 10) / 10}% of ${many(answers.requests, 'request')} in ${answers.minutes} minutes`
        : `No requests in ${answers.minutes} minutes`,
    },
    {
      name: 'Backups',
      state: !backup ? 'off' : now - backup.value > BACKUP_LATE ? 'down' : 'ok',
      detail: backup
        ? `Last one ${ago(now - backup.value)}`
        : 'KIOSK has no record of one. backup.sh leaves the mark',
    },
  ];
}
