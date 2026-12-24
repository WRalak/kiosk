import { LANGUAGE_CODES, type Language } from '@kiosk/shared-types';
import { localMinutes } from '@kiosk/utilities';
import { sql } from 'drizzle-orm';
import type { Deps } from '../app';
import { rows } from '../database/model';
import { transaction } from '../db';
import * as t from '../models';
import {
  Broadcast,
  BroadcastCopy,
  type Audience,
  type BroadcastCopyDoc,
  type BroadcastDoc,
  type Texts,
} from '../models/care';
import { Account } from '../models/identity';
import { Business, Rider } from '../models/marketplace';
import { configAt } from './config';
import { inEachCountry } from './countries';
import { beat } from './monitor';
import { deliver } from './notify';

const DAY = 86_400_000;
const BATCH = 100;
type Kind = BroadcastDoc['kind'];
const ago = (days: number, now: Date) => new Date(now.getTime() - days * DAY);
const oneOf = (values: readonly string[]) => sql`any(${sql.param(values)}::text[])`;

/** Everyone it is meant for, with what decides whether and how it reaches them. */
function meantFor(deps: Deps, to: Audience, now: Date) {
  const a = t.accounts;
  const reviewers = deps.env.REVIEW_LOGINS.map((r) => r.phone);
  const { orders: o, addresses, businesses: b, staff: s, riders: r } = t;
  const ordered = (since: Date | null) =>
    sql`exists (select 1 from ${o} where ${o.customerId} = ${a.id} ${since ? sql`and ${o.createdAt} >= ${since}` : sql``})`;
  const who = {
    customer: [
      ...(to.estates.length
        ? [
            sql`exists (select 1 from ${addresses} where ${addresses.accountId} = ${a.id} and ${addresses.estate} = ${oneOf(to.estates)})`,
          ]
        : []),
      ...(to.categories.length
        ? [
            sql`exists (select 1 from ${o} join ${b} on ${b.id} = ${o.businessId} where ${o.customerId} = ${a.id} and ${b.category} = ${oneOf(to.categories)})`,
          ]
        : []),
      ...(to.activity === 'new' ? [sql`${a.createdAt} >= ${ago(30, now)}`] : []),
      ...(to.activity === 'active' ? [ordered(ago(30, now))] : []),
      ...(to.activity === 'quiet' ? [ordered(null), sql`not ${ordered(ago(60, now))}`] : []),
    ],
    business: [
      sql`exists (select 1 from ${s} join ${b} on ${b.id} = ${s.businessId} where ${s.accountId} = ${a.id} and ${s.active}
        and ${Business.where({
          status: 'active',
          review: false,
          ...(to.estates.length && { estate: { $in: to.estates } }),
          ...(to.categories.length && { category: { $in: to.categories as never[] } }),
        })})`,
    ],
    rider: [
      sql`exists (select 1 from ${r} where ${r.accountId} = ${a.id}
        and ${Rider.where({ suspended: false, ...(to.estates.length && { estate: { $in: to.estates } }) })}
        and exists (select 1 from ${t.roleGrants} where ${t.roleGrants.riderId} = ${r.id} and ${t.roleGrants.status} = 'approved'))`,
    ],
  }[to.to];
  const x = t.sessions;
  return sql`select ${a.id} as id,
      coalesce((select ${t.consents.given} from ${t.consents} where ${t.consents.accountId} = ${a.id} and ${t.consents.kind} = 'marketing'
        order by ${t.consents.at} desc, ${t.consents.id} desc limit 1), false) as agreed,
      (select count(*) from ${t.broadcastCopies} where ${t.broadcastCopies.accountId} = ${a.id} and ${t.broadcastCopies.promotion}
        and ${t.broadcastCopies.createdAt} >= ${ago(7, now)}) as lately,
      exists (select 1 from ${x} where ${x.accountId} = ${a.id} and ${x.pushToken} is not null and ${x.expiresAt} > ${now}
        and (${x.app} is null or ${x.app} = ${to.to})) as push,
      ('everything' = any(${a.limits}) and (${a.limitsUntil} is null or ${a.limitsUntil} > ${now})) as limited
    from ${a} where ${Account.where({ deletion: { $exists: false }, ...(reviewers.length && { phone: { $nin: reviewers } }) })}
      ${who.length ? sql`and ${sql.join(who, sql` and `)}` : sql``}`;
}

/** Outages are told to everyone at any hour. Everything else waits for the morning. */
export async function quietUntil(kind: Kind, at: Date): Promise<Date | null> {
  if (kind === 'outage') return null;
  const { quietFrom, quietTo } = await configAt('messaging');
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const [from, to, now] = [minutes(quietFrom), minutes(quietTo), localMinutes(at)];
  const quiet = from <= to ? now >= from && now < to : now >= from || now < to;
  return quiet ? new Date(at.getTime() + ((to - now + 1440) % 1440) * 60_000) : null;
}

/** Who it would reach, and why the others are left out. */
export async function reachOf(
  deps: Deps,
  message: Pick<BroadcastDoc, 'kind' | 'audience' | 'sms'>,
  now = new Date(),
) {
  const [{ promotionsPerWeek }, { messageOver }] = await Promise.all([
    configAt('messaging'),
    configAt('approvals'),
  ]);
  const promotion = message.kind === 'promotion';
  const free = promotion ? sql`agreed and lately < ${promotionsPerWeek} and not limited` : sql`not limited`;
  const [n] = await rows<{
    limited: number;
    noConsent: number;
    tooMany: number;
    people: number;
    push: number;
  }>(sql`select count(*) filter (where limited)::int as limited,
      count(*) filter (where ${promotion} and not limited and not agreed)::int as "noConsent",
      count(*) filter (where ${promotion} and not limited and agreed and lately >= ${promotionsPerWeek})::int as "tooMany",
      count(*) filter (where ${free})::int as people, count(*) filter (where ${free} and push)::int as push
    from (${meantFor(deps, message.audience, now)}) meant`);
  const rest = n!.people - n!.push;
  return {
    ...n!,
    sms: message.sms ? rest : 0,
    nowhere: message.sms ? 0 : rest,
    needsSecond: n!.people > messageOver,
    quietUntil: (await quietUntil(message.kind, now))?.toISOString() ?? null,
  };
}

export const textFor = (texts: Texts, language: Language) =>
  texts[language] ?? texts.en ?? LANGUAGE_CODES.flatMap((l) => texts[l] ?? [])[0]!;

/**
 * Writes down who gets a copy before any goes out, so nobody gets two. The message is locked while counting, so two
 * servers together can't pass the number of people the sender agreed to, and nothing is claimed once it is cancelled.
 */
const claim = (message: BroadcastDoc, accountIds: string[]): Promise<BroadcastCopyDoc[]> =>
  transaction(async (session) => {
    const open = await Broadcast.findOne({ id: message.id, status: 'sending' }).session(session).forUpdate();
    if (!open) return [];
    const mine = { broadcastId: message.id };
    const room = (open.agreed ?? 0) - (await BroadcastCopy.count(mine, { session }));
    const had = await BroadcastCopy.find({ ...mine, accountId: { $in: accountIds } }).session(session);
    const free = accountIds.filter((id) => !had.some((c) => c.accountId === id)).slice(0, Math.max(0, room));
    if (!free.length) return [];
    const promotion = message.kind === 'promotion';
    return BroadcastCopy.create(
      free.map((accountId) => ({ ...mine, accountId, promotion })),
      { session },
    );
  });

/** A page of one message's sending. */
async function sendSome(deps: Deps, message: BroadcastDoc, now: Date): Promise<void> {
  const { promotionsPerWeek } = await configAt('messaging');
  const promotion = message.kind === 'promotion';
  const sent = await BroadcastCopy.count({ broadcastId: message.id });
  // Never to more people than the sender agreed to, however many have joined since.
  const room = Math.min(BATCH, (message.agreed ?? 0) - sent);
  const next =
    room > 0
      ? await rows<{ id: string }>(sql`select id from (${meantFor(deps, message.audience, now)}) meant
          where not limited ${promotion ? sql`and agreed and lately < ${promotionsPerWeek}` : sql``}
            and not exists (select 1 from ${t.broadcastCopies} where ${t.broadcastCopies.broadcastId} = ${message.id} and ${t.broadcastCopies.accountId} = meant.id)
          order by id limit ${room}`)
      : [];
  const people = await Account.find({ id: { $in: next.map((p) => p.id) } });
  // A few at a time: SMS and push providers both slow down callers in a hurry.
  for (let i = 0; i < people.length; i += 10) {
    const some = people.slice(i, i + 10);
    const copies = await claim(
      message,
      some.map((p) => p.id),
    );
    await Promise.all(
      copies.map(async (copy) => {
        const person = some.find((p) => p.id === copy.accountId)!;
        const text = textFor(message.texts, person.language);
        const status = await deliver(deps, person, text, {
          to: message.audience.to,
          sms: message.sms,
          ...(promotion && { smsEnd: ' To stop: KIOSK app, Account.' }),
        });
        await BroadcastCopy.updateOne({ id: copy.id }, { $set: { status } });
      }),
    );
  }
  if (next.length < room || room <= 0)
    await Broadcast.updateOne(
      { id: message.id, status: 'sending' },
      { $set: { status: 'sent', finishedAt: new Date() } },
    );
}

/** Sends what is due in this country. Stops between pages, so cancelling works half way. */
export async function runBroadcasts(deps: Deps, now = new Date()): Promise<number> {
  const due = await Broadcast.find({
    $or: [{ status: 'sending' }, { status: 'scheduled', scheduledFor: { $lte: now } }],
  }).sort({ scheduledFor: 1 });
  let worked = 0;
  for (const message of due) {
    if (await quietUntil(message.kind, now)) continue;
    if (message.status === 'scheduled')
      await Broadcast.updateOne(
        { id: message.id, status: 'scheduled' },
        { $set: { status: 'sending', startedAt: now } },
      );
    for (;;) {
      const current = await Broadcast.findById(message.id);
      if (current?.status !== 'sending') break;
      await sendSome(deps, current, now);
      worked++;
    }
  }
  return worked;
}

export function scheduleBroadcasts(deps: Deps): NodeJS.Timeout {
  let running = false;
  return setInterval(() => {
    if (running) return;
    running = true;
    inEachCountry(() => runBroadcasts(deps))
      .then(() => beat('messages'))
      .catch((err: unknown) => deps.report('job', err, { message: 'Sending messages failed' }))
      .finally(() => (running = false));
  }, 30_000).unref();
}
