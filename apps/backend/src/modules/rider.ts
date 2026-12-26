import type { FAIL_REASONS } from '@kiosk/shared-types';
import {
  cashInBody,
  cashInResponse,
  emergencyBody,
  sosBody,
  sosResponse,
  failBody,
  objectId,
  okResponse,
  photoBody,
  pinBody,
  riderEarnings,
  riderHistoryResponse,
  riderJob,
  riderJobsResponse,
  riderLocationBody,
  riderResponse,
  riderStatusBody,
  type RiderJob,
} from '@kiosk/validation';
import type { Request } from 'express';
import { z } from 'zod';
import type { DocOf } from '../database/model';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import type { Api } from '../http/route';
import { auth, guards } from '../middleware/auth';
import { Job, type JobDoc } from '../models/delivery';
import { Payout } from '../models/finance';
import { Account } from '../models/identity';
import { Business, Order, Rider } from '../models/marketplace';
import { consume } from '../services/rate-limit';
import { Payment, Ticket } from '../models/payments';
import { configAt } from '../services/config';
import { orderChanged } from '../services/events';
import { daily, dayStart, REAL, sumOf, toPayout } from '../services/finance';
import {
  acceptJob,
  activeJob,
  collectJob,
  declineJob,
  finishDrop,
  offersFor,
  releaseJob,
} from '../services/jobs';
import { balance } from '../services/ledger';
import { isReviewer } from '../services/orders';
import { checkPayment, simulateOutcome, startCashIn } from '../services/payments';
import { requestPayout } from '../services/payouts';
import { metresTo } from '../services/order-record';
import { atTheShop, changed, moveRider, NEAR_KM } from '../services/tracking';

/** A rider sees who and exactly where only while that drop is theirs to make. The PIN is never here. */
async function toJobs(jobs: JobDoc[]): Promise<RiderJob[]> {
  const [businesses, orders] = await Promise.all([
    Business.find({ id: { $in: jobs.map((j) => j.businessId) } }),
    Order.find({ id: { $in: jobs.flatMap((j) => j.drops.map((d) => d.orderId)) } }),
  ]);
  const customers = await Account.find({ id: { $in: orders.map((o) => o.customerId) } });
  return jobs.map((j) => {
    const business = businesses.find((b) => b.id === j.businessId)!;
    const live = j.status === 'accepted' || j.status === 'picked_up';
    const at = (c: number[]) => ({ lng: c[0]!, lat: c[1]! });
    /** To about a kilometre: enough to judge a trip by, not enough to find somebody's home. */
    const around = (c: number[]) => ({
      lng: Math.round(c[0]! * 100) / 100,
      lat: Math.round(c[1]! * 100) / 100,
    });
    return {
      id: String(j.id),
      status: j.status,
      earnings: j.earnings,
      earningLines: j.earningLines.map((l) => ({ label: l.label ?? '', amount: l.amount })),
      distanceKm: j.distanceKm,
      minutes: Math.round(j.distanceKm * 3.4 + j.drops.length * 5),
      cash: j.drops.reduce((n, d) => n + d.collectCash, 0),
      pickup: {
        name: business.name,
        estate: business.estate,
        landmark: business.landmark,
        phone: live ? (business.phone ?? null) : null,
        at: at(j.pickup.coordinates),
      },
      drops: j.drops.map((d) => {
        const order = orders.find((o) => o.id === d.orderId)!;
        const customer = customers.find((c) => c.id === order.customerId);
        const theirs = live && d.status === 'waiting';
        // For somebody else's order the rider deals with the recipient, and hears nothing about the buyer.
        const other = order.recipient;
        return {
          orderId: String(d.orderId),
          number: order.number,
          estate: d.estate,
          landmark: theirs ? (order.address?.landmark ?? '') : '',
          building: theirs ? (order.address?.building ?? '') : '',
          street: theirs ? (order.address?.street ?? '') : '',
          house: theirs ? (order.address?.house ?? '') : '',
          directions: theirs ? (order.address?.directions ?? '') : '',
          instructions: theirs ? (order.instructions ?? null) : null,
          customer: live ? (other ? other.name : customer?.name) || 'Customer' : 'Customer',
          // Whoever is at the door, or else the person who ordered.
          phone: !theirs
            ? null
            : other
              ? (other.phone ?? null)
              : customer && !customer.deletion
                ? order.address?.phone || customer.phone
                : null,
          altPhone: theirs ? (other?.altPhone ?? null) : null,
          forOther: Boolean(other),
          gift: other?.gift ?? false,
          items: d.items,
          collectCash: d.collectCash,
          idAge: order.idAge ?? null,
          status: d.status,
          failReason: d.failReason ?? null,
          at: theirs ? at(d.location.coordinates) : around(d.location.coordinates),
        };
      }),
      arrivedAt: j.arrivedAt?.toISOString() ?? null,
      startedAt: j.acceptedAt?.toISOString() ?? null,
      finishedAt: j.finishedAt?.toISOString() ?? null,
    };
  });
}
const toJob = async (j: JobDoc) => (await toJobs([j]))[0]!;

/** Everything here is scoped to the rider on the session. */
export function riderRoutes(api: Api, deps: Deps): void {
  const { requireRole } = guards(deps);
  const common = { tag: 'Rider', security: 'session', use: requireRole('rider') } as const;
  const id = z.object({ id: objectId });
  const orderId = z.object({ orderId: objectId });
  const riderOf = (req: Request) => Rider.findById(auth(req).riderId ?? '').orFail();
  const review = (req: Request) => isReviewer(deps, auth(req).account.phone);
  const tell = (job: JobDoc) => job.drops.forEach((d) => orderChanged(deps, d.orderId));

  const me = async (req: Request) => {
    const rider = await riderOf(req);
    const open = await Job.find({ status: 'offered', review: review(req) }).select('estate');
    const count = new Map<string, number>();
    for (const j of open) count.set(j.estate, (count.get(j.estate) ?? 0) + 1);
    return {
      id: String(rider.id),
      vehicle: rider.vehicle,
      plate: rider.plate ?? null,
      estate: rider.estate,
      status: rider.status,
      suspended: rider.suspended,
      rating: rider.rating ?? null,
      onTimePct: rider.drops
        ? Math.round((1 - rider.lateDrops / rider.drops) * 100)
        : (rider.onTimePct ?? null),
      documents: rider.documents.map((d) => ({ type: d.type, verified: d.verified })),
      earnedToday: await sumOf({ type: 'rider_earning', riderId: rider.id, at: { $gte: dayStart() } }),
      deliveredToday: await Order.count({
        riderId: rider.id,
        status: 'delivered',
        deliveredAt: { $gte: dayStart() },
      }),
      cashInHand: rider.cashInHand,
      emergency:
        rider.emergency?.name && rider.emergency.phone
          ? { name: rider.emergency.name, phone: rider.emergency.phone }
          : null,
      busy: [...count]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([estate]) => estate),
    };
  };

  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/me',
    summary: 'The signed-in rider',
    response: riderResponse,
    handler: async (_input, req) => me(req),
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/status',
    summary: 'Go online or offline. Location is optional and stops when offline.',
    body: riderStatusBody,
    response: riderResponse,
    handler: async ({ body }, req) => {
      const rider = await riderOf(req);
      if (body.status === 'online') {
        if (rider.suspended)
          throw new ApiError(403, 'SUSPENDED', 'Your rider account is on hold. Call KIOSK.');
        await Rider.updateOne({ id: rider.id, status: 'offline' }, { $set: { status: 'online' } });
        if (body.location) await moveRider(deps, rider.id, body.location);
      } else {
        if (await activeJob(rider.id))
          throw new ApiError(409, 'JOB_OPEN', 'Finish the job you’re on before going offline.');
        await Rider.updateOne(
          { id: rider.id },
          { $set: { status: 'offline' }, $unset: { lastLocation: 1, lastSeenAt: 1 } },
        );
      }
      changed(deps, 'rider');
      return me(req);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/location',
    summary: 'Send a position when the live connection is down',
    body: riderLocationBody,
    response: okResponse,
    handler: async ({ body }, req) => {
      if (body.simulated && deps.env.KIOSK_ENV === 'production')
        throw new ApiError(403, 'NOT_IN_PRODUCTION', 'Simulated positions aren’t allowed here.');
      await moveRider(deps, auth(req).riderId!, body, body);
      return { ok: true as const };
    },
  });

  // ---- Safety ----
  api.route({
    ...common,
    method: 'put',
    path: '/v1/rider/emergency-contact',
    summary: 'Who KIOSK tells if this rider asks for help',
    body: emergencyBody,
    response: riderResponse,
    handler: async ({ body }, req) => {
      await Rider.updateOne({ id: auth(req).riderId! }, { $set: { emergency: body } });
      return me(req);
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/sos',
    summary: 'Ask for help. KIOSK staff are alerted, and the rider’s own contact gets an SMS.',
    status: 201,
    body: sosBody,
    response: sosResponse,
    handler: async ({ body }, req) => {
      const { account } = auth(req);
      // Generous, because a real one must never be refused for being repeated.
      await consume(`sos:${account.id}`, 20, 3600);
      const rider = await riderOf(req);
      const job = await activeJob(rider.id);
      const at = body.location;
      const map = at ? `https://maps.google.com/?q=${at.lat},${at.lng}` : null;
      await Ticket.create({
        accountId: account.id,
        kind: 'safety',
        role: 'rider',
        message: `Rider asked for help: ${body.what}.${map ? ` ${map}` : ' No position.'}${job ? ` On job ${job.id}.` : ''}`,
      });
      const contact = rider.emergency;
      let contactTold = false;
      if (contact?.phone && !isReviewer(deps, account.phone))
        contactTold = await deps.sms
          .send(
            contact.phone,
            `KIOSK: ${account.name} is riding for KIOSK and asked for help (${body.what}). Call them on +${account.phone}.${map ? ` ${map}` : ''}`,
          )
          .then(
            () => true,
            async (err: unknown) => {
              await deps.report('sms', err, { message: 'Safety SMS failed' });
              return false;
            },
          );
      return { ok: true as const, contactTold };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/jobs',
    summary: 'The job in hand, and jobs on offer nearby',
    response: riderJobsResponse,
    handler: async (_input, req) => {
      const rider = await riderOf(req);
      const active = await activeJob(rider.id);
      const offers = active ? [] : await offersFor(rider, review(req));
      return { active: active && (await toJob(active)), offers: await toJobs(offers) };
    },
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/jobs/:id',
    summary: 'One of this rider’s jobs',
    params: id,
    response: riderJob,
    handler: async ({ params }, req) => {
      const job = await Job.findOne({ id: params.id, riderId: auth(req).riderId! });
      if (!job) throw notFound('Job not found.');
      return toJob(job);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/jobs/:id/accept',
    summary: 'Take a job. The first rider to accept gets it.',
    params: id,
    response: riderJob,
    handler: async ({ params }, req) => {
      const job = await acceptJob(await riderOf(req), params.id, review(req));
      tell(job);
      return toJob(job);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/jobs/:id/decline',
    summary: 'Hide a job. It is still offered to others.',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      await declineJob(auth(req).riderId!, params.id);
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/jobs/:id/release',
    summary: 'Give a job back before collecting it',
    params: id,
    response: okResponse,
    handler: async ({ params }, req) => {
      tell(await releaseJob(auth(req).riderId!, params.id));
      return { ok: true as const };
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/jobs/:id/pickup',
    summary: 'The orders are collected',
    params: id,
    response: riderJob,
    handler: async ({ params }, req) => {
      const job = await collectJob(auth(req).riderId!, params.id);
      tell(job);
      return toJob(job);
    },
  });

  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/jobs/:id/arrived',
    summary: 'The rider is at the shop. The server checks the position; waiting pay counts from here.',
    params: id,
    body: riderLocationBody,
    response: riderJob,
    handler: async ({ params, body }, req) => {
      const { account, riderId } = auth(req);
      const mine = { id: params.id, riderId: riderId!, status: 'accepted' as const };
      const job = await Job.findOne(mine);
      if (!job) throw new ApiError(409, 'JOB_MOVED_ON', 'This job has changed. Refresh to see it.');
      if (body.simulated && deps.env.KIOSK_ENV === 'production')
        throw new ApiError(403, 'NOT_IN_PRODUCTION', 'Simulated positions aren’t allowed here.');
      await moveRider(deps, riderId!, body, body);
      if (body.mocked)
        throw new ApiError(
          409,
          'FAKE_POSITION',
          'Your phone is sending a made-up position. Switch off the app that changes it, then try again.',
        );
      const metres = metresTo([body.lng, body.lat], job.pickup.coordinates)!;
      if (metres > NEAR_KM * 1000)
        throw new ApiError(
          409,
          'NOT_THERE',
          `Your phone shows you ${metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`} from the shop. If you’re there, just collect the order.`,
        );
      await atTheShop(deps, job, account.id);
      return toJob(await Job.findOne(mine).orFail());
    },
  });

  const drop = {
    ...common,
    method: 'post',
    params: orderId,
    response: riderJob,
  } as const;
  const done = async (job: JobDoc) => {
    tell(job);
    return toJob(job);
  };
  api.route({
    ...drop,
    path: '/v1/rider/drops/:orderId/confirm',
    summary: 'Finish a delivery with the customer’s PIN, checked on the server',
    body: pinBody,
    handler: async ({ params, body }, req) =>
      done((await finishDrop(deps, await riderOf(req), params.orderId, { how: 'pin', ...body })).job),
  });
  api.route({
    ...drop,
    path: '/v1/rider/drops/:orderId/photo',
    summary: 'Finish a delivery with a photo. These are flagged for a look.',
    body: photoBody,
    handler: async ({ params, body }, req) =>
      done((await finishDrop(deps, await riderOf(req), params.orderId, { how: 'photo', ...body })).job),
  });
  api.route({
    ...drop,
    path: '/v1/rider/drops/:orderId/fail',
    summary: 'Report a delivery that couldn’t be made',
    body: failBody,
    handler: async ({ params, body }, req) =>
      done(
        (
          await finishDrop(deps, await riderOf(req), params.orderId, {
            how: 'fail',
            reason: body.reason as (typeof FAIL_REASONS)[number]['key'],
            note: body.note,
          })
        ).job,
      ),
  });

  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/history',
    summary: 'Finished jobs',
    response: riderHistoryResponse,
    handler: async (_input, req) => ({
      jobs: await toJobs(
        await Job.find({ riderId: auth(req).riderId!, status: 'completed' })
          .sort({ finishedAt: -1 })
          .limit(50),
      ),
    }),
  });

  const earnings = async (req: Request): Promise<z.input<typeof riderEarnings>> => {
    const rider = await riderOf(req);
    const riderId = rider.id;
    const week = dayStart(6);
    const earned = { type: 'rider_earning', riderId };
    const [today, thisWeek, month, bonuses, chart, owed, onItsWay, cash, payouts, rules, jobs] =
      await Promise.all([
        sumOf({ ...earned, at: { $gte: dayStart() } }),
        sumOf({ ...earned, at: { $gte: week } }),
        sumOf({ ...earned, at: { $gte: dayStart(29) } }),
        sumOf({ ...earned, at: { $gte: week }, 'meta.bonus': true }),
        daily(earned, 7),
        balance('rider_payable', { riderId, ...REAL }),
        balance('payouts_in_transit', { riderId, ...REAL }),
        // Less what customers didn't pay for goods that weren't in stock.
        Promise.all([
          sumOf({ type: 'customer_payment', debit: 'rider_cash', riderId, at: { $gte: week } }),
          sumOf({ type: 'refund', credit: 'rider_cash', riderId, at: { $gte: week } }),
        ]).then(([taken, less]) => taken - less),
        Payout.find({ payeeType: 'rider', payeeId: riderId }).sort({ createdAt: -1 }).limit(20),
        configAt('settlements'),
        Job.find({ riderId, status: 'completed', finishedAt: { $gte: week } }),
      ]);
    const drops = (since: Date) =>
      jobs
        .filter((j) => j.finishedAt! >= since)
        .reduce((n, j) => n + j.drops.filter((d) => d.status === 'delivered').length, 0);
    return {
      today,
      week: thisWeek,
      month,
      deliveriesToday: drops(dayStart()),
      deliveriesWeek: drops(week),
      chart,
      bonusesWeek: bonuses,
      owed,
      onItsWay,
      cashHeld: rider.cashInHand,
      cashCollectedWeek: cash,
      available: Math.max(0, owed - rider.cashInHand),
      minimumPayout: rules.minimumPayout,
      payoutTime: rules.riderTime,
      payouts: payouts.map(toPayout),
    };
  };

  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/earnings',
    summary: 'Earnings, cash held and payouts, from the ledger',
    response: riderEarnings,
    handler: async (_input, req) => earnings(req),
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/payouts',
    summary: 'Ask for what’s owed now. KIOSK approves it before it is sent.',
    response: riderEarnings,
    handler: async (_input, req) => {
      const { account, riderId } = auth(req);
      const rider = await Rider.findById(riderId!).orFail();
      await requestPayout(riderId!, rider.payPhone ?? account.phone);
      return earnings(req);
    },
  });

  const cashIn = (p: DocOf<typeof Payment>) => ({
    id: String(p.id),
    status: p.status,
    amount: p.amount,
    simulated: p.simulated,
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/cash-in',
    summary: 'Send collected cash to KIOSK by M-Pesa',
    body: cashInBody,
    response: cashInResponse,
    handler: async ({ body }, req) =>
      cashIn(await startCashIn(deps, auth(req).account, auth(req).riderId!, body.amount)),
  });
  api.route({
    ...common,
    method: 'get',
    path: '/v1/rider/cash-in/:id',
    summary: 'Whether Safaricom has confirmed that money',
    params: id,
    response: cashInResponse,
    handler: async ({ params }, req) => {
      const payment = await Payment.findOne({ id: params.id, riderId: auth(req).riderId! });
      if (!payment) throw notFound('Payment not found.');
      const checked = Date.now() - (payment.lastCheckedAt?.getTime() ?? 0) < 5000;
      return cashIn(payment.status !== 'pending' || checked ? payment : await checkPayment(deps, payment));
    },
  });
  api.route({
    ...common,
    method: 'post',
    path: '/v1/rider/cash-in/:id/simulate',
    summary: 'Confirm a test payment. Real payments refuse it.',
    params: id,
    response: cashInResponse,
    handler: async ({ params }, req) => {
      await simulateOutcome(deps, { id: params.id, riderId: auth(req).riderId! }, 'paid');
      return cashIn(await Payment.findById(params.id).orFail());
    },
  });
}
