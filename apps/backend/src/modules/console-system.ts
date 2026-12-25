import { adminHealth, adminSystem, jobResponse } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Deps } from '../app';
import { rows } from '../database/model';
import { serviceStates } from '../env';
import { ApiError } from '../http/errors';
import type { Api } from '../http/route';
import { guards } from '../middleware/auth';
import * as t from '../models';
import { Broadcast } from '../models/care';
import { Counter } from '../models/commerce';
import { Job } from '../models/delivery';
import { LedgerEntry, Payout } from '../models/finance';
import { Account } from '../models/identity';
import { Fault, Incident, Release } from '../models/ops';
import { Order } from '../models/marketplace';
import { Payment } from '../models/payments';
import { runBroadcasts } from '../services/broadcast';
import { inEachCountry } from '../services/countries';
import { dayStart, REAL } from '../services/finance';
import { answersLately } from '../services/metrics';
import { appWeek, BACKUP_LATE, BEATS, MARKS, runMonitor, type Beat } from '../services/monitor';
import { sweepPayments } from '../services/payments';
import { purgeNow } from '../services/purge';
import { consume } from '../services/rate-limit';
import { healthBoard } from '../services/health-board';
import { reconcile } from '../services/reconcile';
import { act, needPower } from './console';

/** Whether KIOSK itself is well. Only what is really measured is shown; the rest is named as not watched. */
export function consoleSystemRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const health = { tag: 'Admin: system', security: 'admin', use: requireSection('health') } as const;
  api.route({
    method: 'get',
    tag: 'Admin',
    security: 'admin',
    path: '/v1/admin/health',
    summary: 'What is broken now, what broke lately, and whether repeating work is running',
    use: requireSection('health'),
    response: adminHealth,
    handler: async () => {
      const now = Date.now();
      const [open, closed, beats, faults, apps] = await Promise.all([
        Incident.find({ open: true }).sort({ level: 1, openedAt: 1 }),
        Incident.find({ open: false }).sort({ closedAt: -1 }).limit(20),
        Counter.find({ id: /^beat:/ }),
        Fault.totals<{
          kind: (typeof adminHealth)['_output']['faults'][number]['kind'];
          message: string;
          count: number;
          lastAt: Date;
          requestId: string | null;
          version: string | null;
        }>(
          {
            kind: sql`${t.faults.kind}`,
            message: sql`${t.faults.message}`,
            count: sql`count(*)`,
            lastAt: sql`max(${t.faults.at})`,
            requestId: sql`(array_agg(${t.faults.requestId} order by ${t.faults.at} desc))[1]`,
            version: sql`(array_agg(${t.faults.version} order by ${t.faults.at} desc))[1]`,
          },
          { at: { $gte: new Date(now - 7 * 86_400_000) } },
          sql`group by 1, 2 order by 4 desc limit 50`,
        ),
        appWeek(new Date(now)),
      ]);
      const board = await healthBoard(deps, { beats, apps });
      return {
        version: deps.env.RELEASE ?? null,
        incidents: [...open, ...closed].map((i) => ({
          id: String(i.id),
          level: i.level,
          title: i.title,
          detail: i.detail,
          section: i.section,
          openedAt: i.openedAt.toISOString(),
          closedAt: i.closedAt?.toISOString() ?? null,
        })),
        work: Object.entries(BEATS).map(([key, { label, every }]) => {
          const last = beats.find((b) => b.id === `beat:${key as Beat}`)?.value;
          return {
            name: label,
            lastRun: last ? new Date(last).toISOString() : null,
            // Before its first run, it is late only once the API has been up long enough for one.
            late: now - (last ?? now - process.uptime() * 1000) > every * 3 + 5 * 60_000,
          };
        }),
        faults: faults.map((f) => ({
          kind: f.kind,
          message: f.message,
          count: f.count,
          lastAt: f.lastAt.toISOString(),
          requestId: f.requestId ?? null,
          version: f.version ?? null,
        })),
        apps,
        board,
        services: serviceStates(deps.env).map((s) => ({
          name: s.label,
          set: s.state === 'set',
          without: s.without,
        })),
        alerts: {
          webhook: Boolean(deps.env.ALERT_WEBHOOK_URL),
          phones: deps.env.ALERT_PHONES.length,
          heartbeat: Boolean(deps.env.HEARTBEAT_URL),
        },
      };
    },
  });

  /** Work that can be done twice without harm. Money is never sent from here: a failed payout has its own page. */
  const RUNS: Record<string, { name: string; detail: string; run: () => Promise<string> }> = {
    payments: {
      name: 'Check waiting payments',
      detail:
        'Asks each provider again about payments without an answer. It never asks a customer to pay again.',
      run: async () => {
        await inEachCountry(() => sweepPayments(deps));
        return 'Every waiting payment was asked about.';
      },
    },
    reconcile: {
      name: 'Check the ledger',
      detail: 'Compares the last 7 days of the ledger with orders, payments and payouts. It changes nothing.',
      run: async () => {
        const wrong = await reconcile(7);
        return wrong.length
          ? `${wrong.length} to look at: ${wrong.map((w) => w.title).join('; ')}`
          : 'It all adds up.';
      },
    },
    messages: {
      name: 'Send messages that are due',
      detail: 'Carries on where sending stopped. Nobody gets the same one twice.',
      run: async () => {
        let pages = 0;
        await inEachCountry(async () => void (pages += await runBroadcasts(deps)));
        return pages ? 'Sent what was due.' : 'Nothing was due.';
      },
    },
    purge: {
      name: 'Remove what has run out',
      detail: 'Finishes account deletions that are due and removes records past their time.',
      run: async () => {
        const { accounts, expired } = await purgeNow(deps);
        return `${accounts} accounts and ${expired} old records removed.`;
      },
    },
    monitor: {
      name: 'Look for problems',
      detail: 'Runs the monitor now instead of within a minute.',
      run: async () => {
        await runMonitor(deps);
        return 'Looked. Anything found is under Problems.';
      },
    },
  };
  api.route({
    ...health,
    method: 'get',
    path: '/v1/admin/system',
    summary:
      'The database, how the API is answering, work that is waiting, versions, backups and what it costs',
    response: adminSystem,
    handler: async () => {
      const from = performance.now();
      const [size] = await rows<{ bytes: number; connections: number; most: number }>(sql`
        select pg_database_size(current_database())::float8 as bytes,
          (select count(*) from pg_stat_activity where datname = current_database())::int as connections,
          current_setting('max_connections')::int as most`);
      const ms = Math.round((performance.now() - from) * 10) / 10;
      const waiting = { $in: ['sending', 'unknown'] as ('sending' | 'unknown')[] };
      const [tables, [files], payments, payouts, trips, messages, leaving, releases, marks, costs, buyers] =
        await Promise.all([
          rows<{ name: string; rows: number; bytes: number }>(sql`
          select c.relname as name, greatest(c.reltuples, 0)::float8 as rows, pg_total_relation_size(c.oid)::float8 as bytes
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind = 'r' and n.nspname = 'public' order by 3 desc limit 12`),
          rows<{ count: number; bytes: number }>(
            sql`select count(*)::int as count, coalesce(sum(size), 0)::float8 as bytes from ${t.uploads}`,
          ),
          Payment.find({ ...REAL, status: 'pending' }).sort({ createdAt: 1 }),
          Payout.find({ status: waiting }).sort({ createdAt: 1 }),
          Job.find({ review: false, status: 'offered' }).sort({ createdAt: 1 }),
          Broadcast.find({ status: { $in: ['scheduled', 'sending'] } }).sort({ scheduledFor: 1 }),
          Account.find({
            'deletion.purgeAfter': { $lte: new Date() },
            'deletion.purgedAt': { $exists: false },
          }),
          Release.find().sort({ startedAt: -1 }).limit(10),
          Counter.find({ id: { $in: Object.values(MARKS) } }),
          LedgerEntry.totals<{ month: string; what: string; amount: number }>(
            {
              month: sql`to_char(${t.ledgerEntries.at}, 'YYYY-MM')`,
              what: sql`coalesce(${t.ledgerEntries.meta} ->> 'category', 'other')`,
              amount: sql`sum(${t.ledgerEntries.amount})`,
            },
            { ...REAL, debit: 'operating_expense', at: { $gte: dayStart(92) } },
            sql`group by 1, 2 order by 1 desc, 3 desc`,
          ),
          Order.totals<{ month: string; n: number }>(
            {
              month: sql`to_char(${t.orders.deliveredAt}, 'YYYY-MM')`,
              n: sql`count(distinct ${t.orders.customerId})`,
            },
            { review: { $ne: true }, status: 'delivered', deliveredAt: { $gte: dayStart(92) } },
            sql`group by 1`,
          ),
        ]);
      const mark = (id: string) => marks.find((m) => m.id === id)?.value;
      const iso = (at: number | undefined) => (at ? new Date(at).toISOString() : null);
      const [last, restored] = [mark(MARKS.backup), mark(MARKS.restore)];
      const row = (name: string, list: { createdAt: Date }[], detail: string) => ({
        name,
        count: list.length,
        oldest: list[0]?.createdAt.toISOString() ?? null,
        detail,
      });
      return {
        version: deps.env.RELEASE ?? null,
        upSince: new Date(Date.now() - process.uptime() * 1000).toISOString(),
        database: {
          ok: true,
          ms,
          bytes: size!.bytes,
          connections: size!.connections,
          maxConnections: size!.most,
          tables,
        },
        files: files!,
        answers: answersLately(),
        waiting: [
          row('Payments without an answer', payments, 'Asked about every 2 minutes'),
          row('Payouts without an answer', payouts, 'A person settles these on the Payouts page'),
          row('Trips without a rider', trips, 'Offered to riders nearby'),
          row('Messages to send', messages, 'Scheduled or being sent'),
          row('Deleted accounts to finish', leaving, 'Done every hour'),
        ],
        jobs: Object.entries(RUNS).map(([key, { name, detail }]) => ({ key, name, detail })),
        releases: releases.map((r) => ({ version: r.id, at: r.startedAt.toISOString() })),
        backups: {
          last: iso(last),
          restored: iso(restored),
          late: last !== undefined && Date.now() - last > BACKUP_LATE,
        },
        costs,
        costEach: [...new Set(costs.map((c) => c.month))].map((month) => {
          const total = costs.filter((c) => c.month === month).reduce((sum, c) => sum + c.amount, 0);
          const customers = buyers.find((b) => b.month === month)?.n ?? 0;
          return { month, total, customers, each: customers ? Math.round(total / customers) : null };
        }),
        notWatched: [
          { name: 'Redis', why: 'KIOSK doesn’t use it. Limits, queues and counters live in PostgreSQL.' },
          {
            name: 'Server memory, processor and disk over time',
            why: 'Health shows this moment, on the server that answered. Your hosting provider keeps the history.',
          },
          {
            name: 'Hosting and SMS bills',
            why: 'No provider sends them here. The costs shown are the ones recorded in Money.',
          },
          {
            name: 'Other copies of the API',
            why: 'Response times are from the copy that answered this page, since it started.',
          },
        ],
      };
    },
  });
  api.route({
    ...health,
    method: 'post',
    path: '/v1/admin/health/run/:id',
    summary: 'Do a piece of background work now. Only work that is safe to repeat is on the list.',
    params: z.object({ id: z.string().max(40) }),
    response: jobResponse,
    handler: async ({ params }, req) => {
      await needPower(req, 'jobs');
      const job = Object.hasOwn(RUNS, params.id) ? RUNS[params.id]! : null;
      if (!job) throw new ApiError(404, 'NOT_FOUND', 'There is no work with that name.');
      await consume(`run:${params.id}`, 6, 60, 'It has just run. Wait a minute.');
      await act(req, `Ran by hand: ${job.name}`, params.id, async () => undefined, {
        subject: ['system', params.id],
      });
      return { ok: true as const, detail: await job.run() };
    },
  });
}
