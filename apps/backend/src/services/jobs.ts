import { sql } from 'drizzle-orm';
import type { Filter } from '../database/model';
import { jobs, type Drop } from '../models/delivery';
import { WALK_KM, type FAIL_REASONS } from '@kiosk/shared-types';
import { distanceKm, riderPay, localTime, fromLocal } from '@kiosk/utilities';
import type { ConfigOf } from '@kiosk/validation';
import type { DocOf } from '../database/model';
import { isDuplicate, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Job, type JobDoc } from '../models/delivery';
import { LedgerEntry } from '../models/finance';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { configAt } from './config';
import { lockPayee, post } from './ledger';
import { bookSubsidies } from './margin';
import { FAR_METRES, metresTo, noteOrder, whereNow } from './order-record';
import { noteRisk } from './recipients';
import { closeOrder, completeOrder, moveOrder } from './orders';
import { checkHandover, noted } from './restricted';
import { checkProof, type Proof } from './proof';
import { itemsNow, offOf, shortagesOf } from './shortages';
import { spendProof } from './storage';
import { centres } from './zones';

const MAX_DROPS = 3;
/** Drops this close together go on one trip. */
const SAME_WAY_KM = 3;
const OFFER_WITHIN_KM = 8;
const FRESH = 10 * 60_000;
export const LATE_AFTER = 60 * 60_000;
/** When it should be at the customer's door. Riders' on-time share is counted against the same moment. */
export const dueAt = (o: Pick<OrderDoc, 'scheduledFor' | 'createdAt'>): Date =>
  new Date((o.scheduledFor ?? o.createdAt).getTime() + LATE_AFTER);

type RiderDoc = DocOf<typeof Rider>;
type At = number[];
const pointAt = (coordinates: At) => ({ type: 'Point' as const, coordinates });
type Centres = Awaited<ReturnType<typeof centres>>;
export const pickupOf = (
  b: { location?: { coordinates: number[] } | null; estate: string },
  centre: Centres,
): At => b.location?.coordinates ?? centre(b.estate);
export const dropOf = (o: OrderDoc, centre: Centres): At =>
  o.address?.location?.coordinates ?? centre(o.address?.estate ?? '');

interface Leg {
  estate: string;
  location: { coordinates: At };
  items: number;
  status: string;
}
/** How far each drop is from the stop before it. Cancelled drops aren't visited. */
const legsOf = (from: At, drops: Leg[]) => {
  let at = from;
  return drops.map(({ estate, location, items, status }) => {
    const cancelled = status === 'cancelled';
    const km = cancelled ? 0 : distanceKm(at, location.coordinates);
    if (!cancelled) at = location.coordinates;
    return { estate, items, km, cancelled, failed: status === 'failed' };
  });
};

/** Offers a ready order to riders, on the same trip as another from this business if it's on the way. */
export async function dispatch(order: OrderDoc, session: Tx): Promise<void> {
  // Without this the trip was never costed, so nobody agreed to pay for it.
  if (!order.economics)
    throw new ApiError(409, 'OWN_DELIVERY', 'This order was placed for your own staff to deliver.');
  const business = await Business.findById(order.businessId).session(session).orFail();
  const config = await configAt('riderPay');
  const centre = await centres();
  const pickup = pickupOf(business, centre);
  const missing = await shortagesOf(order.id, session);
  const drop = {
    orderId: order.id,
    estate: order.address?.estate ?? business.estate,
    location: pointAt(dropOf(order, centre)),
    collectCash: order.paymentMethod === 'cash' ? order.total - offOf(missing) : 0,
    items: itemsNow(order, missing).reduce((n, i) => n + i.qty, 0),
    status: 'waiting' as const,
  };
  const offered = await Job.find({
    businessId: business.id,
    status: 'offered',
    $sql: sql`jsonb_array_length(${jobs.drops}) < ${MAX_DROPS}`,
  }).session(session);
  const same = offered.find((j) =>
    j.drops.some((d) => distanceKm(d.location.coordinates, drop.location.coordinates) <= SAME_WAY_KM),
  );
  // Nearest drop first.
  const drops = [...(same?.drops ?? []), drop].sort(
    (a, b) => distanceKm(pickup, a.location.coordinates) - distanceKm(pickup, b.location.coordinates),
  );
  const legs = legsOf(pickup, drops);
  const km = Math.round(legs.reduce((n, l) => n + l.km, 0) * 10) / 10;
  const pay = riderPay(config, { drops: legs, at: new Date() });
  const values = { drops, distanceKm: km, earnings: pay.total, earningLines: pay.lines };
  if (same) {
    const joined = await Job.updateOne({ id: same.id, status: 'offered' }, { $set: values }, { session });
    if (joined.matchedCount) return;
  }
  await Job.create(
    [
      {
        ...values,
        businessId: business.id,
        estate: business.estate,
        pickup: pointAt(pickup),
        review: order.review,
      },
    ],
    { session },
  );
}

const cashOf = (job: JobDoc) => job.drops.reduce((n, d) => n + d.collectCash, 0);
const cashRoom = (config: ConfigOf<'riderPay'>, rider: RiderDoc) =>
  config.cashLimit ? config.cashLimit - rider.cashInHand : Infinity;

const near = (rider: RiderDoc, job: JobDoc, centre: Centres) => {
  const fresh = rider.lastLocation && rider.lastSeenAt && Date.now() - rider.lastSeenAt.getTime() < FRESH;
  const from = fresh ? rider.lastLocation!.coordinates : centre(rider.estate);
  return distanceKm(from, job.pickup.coordinates);
};

/** Where a rider chose to work. Riders from before that was asked get trips from anywhere near. */
const inArea = (rider: RiderDoc, job: JobDoc) => !rider.areas.length || rider.areas.includes(job.estate);
/** Nobody carries shopping across town on foot. */
const canGo = (rider: RiderDoc, job: JobDoc) => rider.vehicle !== 'on_foot' || job.distanceKm <= WALK_KM;

export async function offersFor(rider: RiderDoc, review: boolean): Promise<JobDoc[]> {
  if (rider.status !== 'online' || rider.suspended) return [];
  const config = await configAt('riderPay');
  const centre = await centres();
  const jobs = await Job.find({ status: 'offered', declinedBy: { $ne: rider.id }, review })
    .sort({ createdAt: 1 })
    .limit(200);
  return (
    jobs
      // A store reviewer's phone is usually on another continent.
      .filter(
        (j) =>
          (review || (near(rider, j, centre) <= OFFER_WITHIN_KM && inArea(rider, j) && canGo(rider, j))) &&
          cashOf(j) <= cashRoom(config, rider),
      )
      .sort((a, b) => near(rider, a, centre) - near(rider, b, centre))
      .slice(0, 10)
  );
}

/** Riders who would see a job, for telling them about it. */
export async function ridersNear(job: JobDoc): Promise<string[]> {
  if (job.review) return [];
  const centre = await centres();
  const riders = await Rider.find({ status: 'online', suspended: false }).limit(500);
  return riders
    .filter((r) => near(r, job, centre) <= OFFER_WITHIN_KM && inArea(r, job) && canGo(r, job))
    .sort((a, b) => near(a, job, centre) - near(b, job, centre))
    .slice(0, 10)
    .map((r) => r.accountId);
}

export const activeJob = (riderId: string) =>
  Job.findOne({ riderId, status: { $in: ['accepted', 'picked_up'] } });

const orderScope = (job: JobDoc, riderId: string, orderId: string) => ({
  id: orderId,
  riderId,
  businessId: job.businessId,
});

export const acceptJob = (rider: RiderDoc, jobId: string, review: boolean): Promise<JobDoc> =>
  oneJobEach(() => transaction((session) => takeJob(rider, jobId, review, session)));
/** A rider has one open job at a time, which the database enforces. */
export async function oneJobEach<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isDuplicate(err)) throw new ApiError(409, 'JOB_OPEN', 'Finish the job you’re on first.');
    throw err;
  }
}
/** Puts an offered job in a rider's hands, whether they took it or staff gave it to them. */
export async function takeJob(rider: RiderDoc, jobId: string, review: boolean, session: Tx): Promise<JobDoc> {
  if (rider.suspended) throw new ApiError(403, 'SUSPENDED', 'Your rider account is on hold. Call KIOSK.');
  if (rider.status === 'offline') throw new ApiError(409, 'OFFLINE', 'Go online to accept jobs.');
  const config = await configAt('riderPay');
  const job = await Job.findOneAndUpdate(
    { id: jobId, status: 'offered', declinedBy: { $ne: rider.id }, review },
    { $set: { status: 'accepted', riderId: rider.id, acceptedAt: new Date() } },
    { session },
  );
  if (!job) throw new ApiError(409, 'JOB_TAKEN', 'Another rider has taken this job.');
  if (cashOf(job) > cashRoom(config, rider))
    throw new ApiError(409, 'CASH_LIMIT', 'Hand in the cash you’re holding first.');
  for (const { orderId } of job.drops)
    await moveOrder(
      { id: orderId, businessId: job.businessId },
      ['ready'],
      'rider_assigned',
      session,
      { riderId: rider.id },
      { deliveryMode: 'kiosk_rider' },
    );
  await Rider.updateOne({ id: rider.id }, { $set: { status: 'on_delivery' } }, { session });
  return job;
}

/** Jobs no rider has, and the free riders for each, nearest first. */
export async function openJobs() {
  const [config, centre, jobs, riders] = await Promise.all([
    configAt('riderPay'),
    centres(),
    Job.find({ status: 'offered', review: false }).sort({ createdAt: 1 }).limit(50),
    Rider.find({ status: 'online', suspended: false }).limit(200),
  ]);
  return jobs.map((job) => ({
    job,
    cash: cashOf(job),
    riders: riders
      .map((rider) => ({
        rider,
        km: Math.round(near(rider, job, centre) * 10) / 10,
        fresh: Boolean(rider.lastSeenAt && Date.now() - rider.lastSeenAt.getTime() < FRESH),
        cannot: job.declinedBy.includes(rider.id)
          ? 'Turned this job down'
          : cashOf(job) > cashRoom(config, rider)
            ? 'Holds too much cash'
            : !canGo(rider, job)
              ? 'Too far on foot'
              : null,
      }))
      .sort((a, b) => Number(Boolean(a.cannot)) - Number(Boolean(b.cannot)) || a.km - b.km)
      .slice(0, 8),
  }));
}

export async function declineJob(riderId: string, jobId: string): Promise<void> {
  await Job.updateOne({ id: jobId, status: 'offered' }, { $addToSet: { declinedBy: riderId } });
}

/** Hands an accepted job back before collecting it. */
export const releaseJob = (riderId: string, jobId: string): Promise<JobDoc> =>
  transaction((session) => handBack(riderId, jobId, session));

/** Staff take a job off a rider who isn't coming. They are signed off, so they aren't offered the next one. */
export async function takeBackJob(orderId: string, session: Tx): Promise<JobDoc> {
  const job = await Job.findOne({
    status: 'accepted',
    drops: { $elemMatch: { orderId, status: 'waiting' } },
  }).session(session);
  if (!job?.riderId)
    throw new ApiError(
      409,
      'NOT_WITH_RIDER',
      'Only a job a rider has accepted and not collected can be moved.',
    );
  return handBack(job.riderId, job.id, session, 'offline');
}

async function handBack(
  riderId: string,
  jobId: string,
  session: Tx,
  then: 'online' | 'offline' = 'online',
): Promise<JobDoc> {
  const job = await Job.findOneAndUpdate(
    { id: jobId, riderId, status: 'accepted' },
    {
      $set: { status: 'offered' },
      $unset: { riderId: 1, acceptedAt: 1, arrivedAt: 1 },
      $addToSet: { declinedBy: riderId },
    },
    { session },
  );
  if (!job) throw new ApiError(409, 'JOB_MOVED_ON', 'You’ve already collected this job.');
  for (const d of job.drops)
    if (d.status === 'waiting') {
      await moveOrder(orderScope(job, riderId, d.orderId), ['rider_assigned'], 'ready', session);
      await Order.updateOne({ id: d.orderId }, { $unset: { riderId: 1 } }, { session });
    }
  await Rider.updateOne(
    { id: riderId },
    { $set: { status: then }, ...(then === 'offline' && { $unset: { lastLocation: 1, lastSeenAt: 1 } }) },
    { session },
  );
  return job;
}

export async function collectJob(riderId: string, jobId: string): Promise<JobDoc> {
  return transaction(async (session) => {
    const job = await Job.findOneAndUpdate(
      { id: jobId, riderId, status: 'accepted' },
      { $set: { status: 'picked_up', pickedUpAt: new Date() } },
      { session },
    );
    if (!job) throw new ApiError(409, 'JOB_MOVED_ON', 'This job has changed. Refresh to see it.');
    const waiting = job.drops.filter((d) => d.status === 'waiting');
    for (const d of waiting)
      await moveOrder(orderScope(job, riderId, d.orderId), ['rider_assigned'], 'picked_up', session);
    if (waiting[0])
      await moveOrder(orderScope(job, riderId, waiting[0].orderId), ['picked_up'], 'on_the_way', session);
    const rider = await Rider.findById(riderId).session(session).orFail();
    const metres = metresTo(whereNow(rider), job.pickup.coordinates);
    for (const d of waiting) await noteOrder(d.orderId, 'collected', { metres }, session);
    if (metres !== undefined && metres > FAR_METRES && waiting[0])
      await noteRisk(
        'far_pickup',
        { accountId: rider.accountId, orderId: waiting[0].orderId, detail: `${metres} m from the shop` },
        session,
      );
    return job;
  });
}

type Finish =
  | (Proof & { idChecked: boolean })
  | { how: 'fail'; reason: (typeof FAIL_REASONS)[number]['key']; note?: string | undefined };

/** Changes one waiting drop of a job. The job is locked first, so two changes to one trip take turns. */
async function endDrop(
  which: Filter<typeof jobs>,
  orderId: string,
  session: Tx,
  end: Partial<Drop>,
): Promise<JobDoc | null> {
  const job = await Job.findOne({ ...which, drops: { $elemMatch: { orderId, status: 'waiting' } } })
    .session(session)
    .forUpdate();
  if (!job) return null;
  const drops = job.drops.map((d) =>
    d.orderId === orderId && d.status === 'waiting' ? { ...d, ...end } : d,
  );
  return Job.findOneAndUpdate({ id: job.id }, { $set: { drops } }, { session });
}

/** Ends one drop. The PIN is checked here and never sent to the rider. */
export async function finishDrop(
  deps: Deps,
  rider: RiderDoc,
  orderId: string,
  finish: Finish,
): Promise<{ job: JobDoc; order: OrderDoc }> {
  const live = await Job.findOne({
    riderId: rider.id,
    status: 'picked_up',
    drops: { $elemMatch: { orderId, status: 'waiting' } },
  });
  if (!live) throw notFound('This drop isn’t on your current job.');
  if (finish.how !== 'fail') await checkHandover(await Order.findById(orderId).orFail(), finish.idChecked);
  if (finish.how !== 'fail') await checkProof(deps, orderId, finish, rider.accountId);

  const drop = live.drops.find((d) => String(d.orderId) === orderId)!;
  const metres = metresTo(whereNow(rider), drop.location.coordinates);
  const far = metres !== undefined && metres > FAR_METRES;
  const flags = [
    ...(finish.how === 'photo' ? ['photo_proof'] : []),
    ...(finish.how === 'photo' && drop.collectCash ? ['cash_without_pin'] : []),
    ...(finish.how !== 'pin' && far ? ['far_from_address'] : []),
    ...(finish.how !== 'pin' && metres === undefined ? ['no_location'] : []),
  ];

  return transaction(async (session) => {
    const now = new Date();
    const job = await endDrop({ id: live.id, status: 'picked_up' }, orderId, session, {
      status: finish.how === 'fail' ? 'failed' : 'delivered',
      doneAt: now,
      ...(finish.how === 'fail'
        ? { failReason: finish.reason, failNote: finish.note }
        : { proof: finish.how }),
    });
    if (!job) throw new ApiError(409, 'ALREADY_DONE', 'This drop is already finished.');
    if (finish.how === 'photo') await spendProof(finish.key, session);
    const scope = orderScope(job, rider.id, drop.orderId);
    const from = ['on_the_way', 'picked_up'] as const;
    const extra = {
      ...(finish.how === 'photo' && { proofPhotoKey: finish.key }),
    };
    if (finish.how === 'photo' || flags.length)
      await Order.updateOne(scope, { $set: extra, $addToSet: { flags: { $each: flags } } }, { session });
    if (finish.how === 'fail')
      await noteOrder(orderId, 'not_delivered', { value: finish.reason, metres }, session);
    else {
      await noteOrder(orderId, finish.how === 'pin' ? 'pin_right' : 'photo', {}, session);
      await noteOrder(orderId, 'handed_over', { metres }, session);
    }
    const order =
      finish.how === 'fail'
        ? await closeOrder(
            scope,
            from,
            'cancelled',
            rider.accountId,
            'The rider couldn’t deliver this order',
            session,
            { failReason: finish.reason },
          )
        : await completeOrder(scope, from, rider.accountId, session);
    if (finish.how === 'fail' && order.idAge)
      await noted(
        'not_handed_over',
        { businessId: order.businessId, orderId: order.id, by: rider.accountId, detail: finish.reason },
        session,
      );
    if (far && finish.how !== 'fail')
      await noteRisk(
        'far_finish',
        {
          accountId: rider.accountId,
          orderId,
          detail: `${metres} m from the address, with ${finish.how === 'pin' ? 'the customer’s PIN' : 'a photo'}`,
        },
        session,
      );
    const late = now > dueAt(order);
    await Rider.updateOne({ id: rider.id }, { $inc: { drops: 1, lateDrops: late ? 1 : 0 } }, { session });
    const next = job.drops.find((d) => d.status === 'waiting');
    if (next) await moveOrder(orderScope(job, rider.id, next.orderId), ['picked_up'], 'on_the_way', session);
    return { job: next ? job : await endJob(job, session), order };
  });
}

/** Takes a cancelled order off its trip. */
export async function dropCancelled(orderId: string, session: Tx): Promise<void> {
  const job = await endDrop({ status: { $in: ['offered', 'accepted', 'picked_up'] } }, orderId, session, {
    status: 'cancelled',
    doneAt: new Date(),
  });
  if (!job || job.drops.some((d) => d.status === 'waiting')) return;
  if (job.riderId) await endJob(job, session);
  else
    await Job.updateOne(
      { id: job.id },
      { $set: { status: 'cancelled', finishedAt: new Date() } },
      { session },
    );
}

/** Works out the rider's pay from what happened, and books it once. */
async function endJob(job: JobDoc, session: Tx): Promise<JobDoc> {
  const riderId = job.riderId!;
  const config = await configAt('riderPay', job.acceptedAt ?? new Date());
  const now = new Date();
  const waitMinutes =
    job.arrivedAt && job.pickedUpAt
      ? Math.floor((job.pickedUpAt.getTime() - job.arrivedAt.getTime()) / 60_000)
      : 0;
  const pay = riderPay(config, {
    drops: legsOf(job.pickup.coordinates, job.drops),
    at: job.acceptedAt ?? now,
    waitMinutes,
  });
  const delivered = job.drops.filter((d) => d.status === 'delivered').length;
  const ended = await Job.findOneAndUpdate(
    { id: job.id, status: { $in: ['accepted', 'picked_up'] } },
    { $set: { status: 'completed', finishedAt: now, earnings: pay.total, earningLines: pay.lines } },
    { session },
  ).orFail();
  await lockPayee(riderId, session);
  await post(
    [
      {
        key: `earned:${job.id}`,
        type: 'rider_earning',
        debit: 'rider_cost',
        credit: 'rider_payable',
        amount: pay.total,
        riderId,
        businessId: job.businessId,
        ...(job.drops.length === 1 && { orderId: job.drops[0]!.orderId }),
        reference: `${job.drops.length} drop${job.drops.length > 1 ? 's' : ''}`,
        simulated: job.review,
        meta: { jobId: job.id, lines: pay.lines },
      },
    ],
    'system:jobs',
    session,
  );
  // Paying for failed and cancelled drops is an ordinary cost, never a promotion.
  const undelivered = job.drops.reduce(
    (n, d) =>
      n + (d.status === 'failed' ? config.failedDrop : d.status === 'cancelled' ? config.cancelled : 0),
    0,
  );
  await bookSubsidies(ended, pay.total - undelivered, session);
  if (delivered && config.dailyBonus.drops && config.dailyBonus.amount && !job.review) {
    const day = localTime(now).toISOString().slice(0, 10);
    const today = await Job.find({
      riderId,
      status: 'completed',
      finishedAt: { $gte: fromLocal(day) },
    }).session(session);
    const drops = today.reduce((n, j) => n + j.drops.filter((d) => d.status === 'delivered').length, 0);
    const key = `daily-bonus:${riderId}:${day}`;
    if (drops >= config.dailyBonus.drops && !(await LedgerEntry.exists({ key }, { session })))
      await post(
        [
          {
            key,
            type: 'rider_earning',
            debit: 'rider_cost',
            credit: 'rider_payable',
            amount: config.dailyBonus.amount,
            riderId,
            reference: `Bonus for ${config.dailyBonus.drops} deliveries`,
            meta: { bonus: true },
          },
        ],
        'system:jobs',
        session,
      );
  }
  await Rider.updateOne({ id: riderId, status: 'on_delivery' }, { $set: { status: 'online' } }, { session });
  return ended;
}
