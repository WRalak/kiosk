import { LANGUAGES, MESSAGE_KINDS, READY_LANGUAGES } from '@kiosk/shared-types';
import { formatPhone, maskPhone } from '@kiosk/utilities';
import {
  adminMessage,
  adminMessages,
  madeResponse,
  doneResponse,
  jobResponse,
  messageBody,
  normalisePhone,
  objectId,
  okResponse,
  pageQuery,
  reasonBody,
  sendMessageBody,
  templateBody,
  testMessageBody,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Deps } from '../app';
import type { Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { adminOf, guards } from '../middleware/auth';
import * as t from '../models';
import { Broadcast, BroadcastCopy, MessageTemplate, type BroadcastDoc, type Texts } from '../models/care';
import { Account } from '../models/identity';
import { reachOf, textFor } from '../services/broadcast';
import { configAt } from '../services/config';
import { deliver } from '../services/notify';
import { consume } from '../services/rate-limit';
import { channelsOf } from './console-care';
import { act, needPower, PAGE, paging, twoPeople } from './console';

/** Messages to many people: written, counted, tested, then sent, never the other way round. */
export function consoleMessageRoutes(api: Api, deps: Deps): void {
  const { requireSection } = guards(deps);
  const messages = { tag: 'Admin: messages', security: 'admin', use: requireSection('messaging') } as const;
  const id = z.object({ id: objectId });

  const toRows = async (found: BroadcastDoc[]) => {
    const copies = await BroadcastCopy.totals<{ id: string; status: string; n: number }>(
      {
        id: sql`${t.broadcastCopies.broadcastId}`,
        status: sql`${t.broadcastCopies.status}`,
        n: sql`count(*)`,
      },
      { broadcastId: { $in: found.map((m) => m.id) } },
      sql`group by 1, 2`,
    );
    return found.map((m) => {
      const n = (status: string) => copies.find((c) => c.id === m.id && c.status === status)?.n ?? 0;
      return {
        id: m.id,
        kind: m.kind,
        audience: m.audience as never,
        texts: m.texts,
        sms: m.sms,
        status: m.status,
        agreed: m.agreed ?? null,
        by: m.by,
        at: m.createdAt.toISOString(),
        scheduledFor: m.scheduledFor?.toISOString() ?? null,
        finishedAt: m.finishedAt?.toISOString() ?? null,
        testedAt: m.testedAt?.toISOString() ?? null,
        copies: {
          push: n('push'),
          sms: n('sms'),
          nowhere: n('nowhere'),
          failed: n('failed'),
          sending: n('sending'),
        },
      };
    });
  };
  const checkTexts = (texts: Texts) => {
    if (!texts.en)
      throw new ApiError(
        400,
        'ENGLISH_FIRST',
        'Write it in English at least. Everyone without their own language gets that one.',
      );
  };

  api.route({
    ...messages,
    method: 'get',
    path: '/v1/admin/messages',
    summary: 'Messages sent to many people, templates, and who has asked not to get any',
    query: pageQuery,
    response: adminMessages,
    handler: async ({ query }) => {
      const match = {
        ...(['draft', 'waiting', 'scheduled', 'sending', 'sent', 'cancelled'].includes(query.view) && {
          status: query.view as BroadcastDoc['status'],
        }),
        ...((MESSAGE_KINDS as readonly string[]).includes(query.view) && {
          kind: query.view as BroadcastDoc['kind'],
        }),
        ...(query.q && {
          $sql: sql`${t.broadcasts.texts}::text ilike ${`%${query.q.replace(/[%_\\]/g, '\\$&')}%`}`,
        }),
      };
      const { skip, limit } = paging(query.page);
      const [found, total, templates, limits, approvals, [people]] = await Promise.all([
        Broadcast.find(match).sort({ createdAt: -1 }).skip(skip).limit(limit),
        Broadcast.count(match),
        MessageTemplate.find().sort({ name: 1 }),
        configAt('messaging'),
        configAt('approvals'),
        Account.totals<{ all: number; yes: number; asked: number }>(
          {
            all: sql`count(*)`,
            yes: sql`count(*) filter (where (select ${t.consents.given} from ${t.consents} where ${t.consents.accountId} = ${t.accounts.id} and ${t.consents.kind} = 'marketing' order by ${t.consents.at} desc, ${t.consents.id} desc limit 1))`,
            asked: sql`count(*) filter (where exists (select 1 from ${t.consents} where ${t.consents.accountId} = ${t.accounts.id} and ${t.consents.kind} = 'marketing'))`,
          },
          { deletion: { $exists: false } },
        ),
      ]);
      return {
        rows: await toRows(found),
        total,
        page: query.page,
        pageSize: PAGE,
        templates: templates.map((x) => ({ id: x.id, name: x.name, kind: x.kind, texts: x.texts })),
        channels: channelsOf(deps),
        suppressed: { optedOut: people!.asked - people!.yes, neverAsked: people!.all - people!.asked },
        limits: { ...limits, messageOver: approvals.messageOver },
        languages: READY_LANGUAGES.map((code) => ({ code, name: LANGUAGES[code].name })),
      };
    },
  });
  api.route({
    ...messages,
    method: 'post',
    path: '/v1/admin/messages',
    summary: 'Write a message. Nothing is sent.',
    status: 201,
    body: messageBody,
    response: madeResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'messages');
      checkTexts(body.texts);
      const made = await act(
        req,
        `Wrote a message (${body.kind})`,
        body.texts.en!.title,
        (session) => Broadcast.create({ ...body, by: adminOf(req).user.email }, { session }),
        { after: { audience: body.audience, texts: body.texts, sms: body.sms } },
      );
      return { ok: true as const, id: made.id };
    },
  });
  const one = async (messageId: string) =>
    (await Broadcast.findById(messageId)) ??
    (() => {
      throw notFound('Message not found.');
    })();
  api.route({
    ...messages,
    method: 'get',
    path: '/v1/admin/messages/:id',
    summary: 'One message, and exactly how many people it would reach now',
    params: id,
    response: adminMessage,
    handler: async ({ params }) => {
      const found = await one(params.id);
      const [row] = await toRows([found]);
      return {
        ...row!,
        reach: ['draft', 'waiting'].includes(found.status) ? await reachOf(deps, found) : null,
      };
    },
  });
  api.route({
    ...messages,
    method: 'post',
    path: '/v1/admin/messages/:id/test',
    summary: 'Send it to one number, to see how it looks',
    params: id,
    body: testMessageBody,
    response: jobResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'messages');
      const found = await one(params.id);
      const phone = normalisePhone(body.phone);
      if (!phone) throw new ApiError(400, 'BAD_PHONE', 'That isn’t a phone number here.');
      await consume(`message-test:${adminOf(req).user.id}`, 10, 86_400, 'That is enough tests for one day.');
      const account = await Account.findOne({ phone, deletion: { $exists: false } });
      const how = await deliver(
        deps,
        account ?? { id: 'none', phone },
        textFor(found.texts, account?.language ?? 'en'),
        { to: found.audience.to, sms: true },
      );
      const arrived = how === 'push' || how === 'sms';
      const seen = async (session: Tx) => {
        if (arrived)
          await Broadcast.updateOne({ id: found.id }, { $set: { testedAt: new Date() } }, { session });
      };
      await act(req, 'Sent a test message', maskPhone(phone), seen, {
        subject: ['message', found.id],
        after: { how },
      });
      return {
        ok: true as const,
        detail: !arrived
          ? `It didn’t get to ${formatPhone(phone)}.`
          : `Sent to ${formatPhone(phone)} as ${how === 'push' ? 'a notification' : 'an SMS'}.`,
      };
    },
  });
  const send = twoPeople(
    deps,
    'message',
    z.object({ id: objectId, people: z.number().int(), at: z.string().optional(), reason: z.string() }),
    async (req, input) => {
      const start = new Date(Math.max(Date.now(), input.at ? Date.parse(input.at) : 0));
      await act(
        req,
        `Sent a message to ${input.people} people`,
        input.id,
        async (session) => {
          const done = await Broadcast.updateOne(
            { id: input.id, status: { $in: ['draft', 'waiting'] } },
            { $set: { status: 'scheduled', agreed: input.people, scheduledFor: start } },
            { session },
          );
          if (!done.matchedCount)
            throw new ApiError(409, 'NOT_DRAFT', 'This message has already gone or was cancelled.');
        },
        {
          subject: ['message', input.id],
          reason: input.reason,
          after: { people: input.people, from: start.toISOString() },
        },
      );
    },
  );
  api.route({
    ...messages,
    method: 'post',
    path: '/v1/admin/messages/:id/send',
    summary:
      'Send it, now or later, to the number of people you were shown. Many people need a second person’s yes.',
    params: id,
    body: sendMessageBody,
    response: doneResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'messages');
      const found = await one(params.id);
      if (!['draft', 'waiting'].includes(found.status))
        throw new ApiError(409, 'NOT_DRAFT', 'This message has already gone or was cancelled.');
      if (found.sms && !deps.env.AT_API_KEY && deps.env.KIOSK_ENV === 'production')
        throw new ApiError(409, 'NO_SMS', 'No SMS provider is set up.');
      if (!found.testedAt)
        throw new ApiError(
          409,
          'NOT_TESTED',
          'Send a test to your own phone first, so somebody has seen it before everyone does.',
        );
      const reach = await reachOf(deps, found);
      if (reach.people !== body.people)
        throw new ApiError(
          409,
          'COUNT_CHANGED',
          `It would now reach ${reach.people} people, not ${body.people}. Look again before you send it.`,
        );
      if (!reach.push && !reach.sms)
        throw new ApiError(
          409,
          'NOBODY',
          'Nobody in this audience has notifications on. Send it by SMS too, or choose other people.',
        );
      const text = found.texts.en ?? textFor(found.texts, 'en');
      const result = await send(
        req,
        reach.needsSecond,
        { id: found.id, ...body },
        {
          title: `${found.kind === 'promotion' ? 'Promotion' : 'Message'} to ${reach.people} people`,
          detail: `${text.title}\n${text.body}\n${reach.push} by notification, ${reach.sms} by SMS, ${reach.nowhere} can’t be reached`,
          subject: ['message', found.id],
          reason: body.reason,
        },
      );
      if (result.waiting)
        await Broadcast.updateOne(
          { id: found.id, status: 'draft' },
          { $set: { status: 'waiting', agreed: reach.people } },
        );
      return result;
    },
  });
  api.route({
    ...messages,
    method: 'post',
    path: '/v1/admin/messages/:id/cancel',
    summary: 'Stop it. People who already have it keep it.',
    params: id,
    body: reasonBody,
    response: okResponse,
    handler: async ({ params, body }, req) => {
      await needPower(req, 'messages');
      await act(
        req,
        'Stopped a message',
        params.id,
        async (session) => {
          const done = await Broadcast.updateOne(
            { id: params.id, status: { $in: ['draft', 'waiting', 'scheduled', 'sending'] } },
            { $set: { status: 'cancelled', finishedAt: new Date() } },
            { session },
          );
          if (!done.matchedCount) throw new ApiError(409, 'FINISHED', 'This message has already gone.');
        },
        { subject: ['message', params.id], reason: body.reason },
      );
      return { ok: true as const };
    },
  });
  api.route({
    ...messages,
    method: 'post',
    path: '/v1/admin/templates',
    summary: 'Keep a text to use again. The same name replaces it.',
    body: templateBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      await needPower(req, 'messages');
      checkTexts(body.texts);
      const before = await MessageTemplate.findOne({ name: body.name });
      await act(
        req,
        'Saved a message template',
        body.name,
        (session) =>
          MessageTemplate.updateOne(
            { name: body.name },
            { $set: { kind: body.kind, texts: body.texts, by: adminOf(req).user.email } },
            { session, upsert: true },
          ),
        { before: before?.texts, after: body.texts },
      );
      return { ok: true as const };
    },
  });
}
