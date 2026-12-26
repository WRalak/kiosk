import type { Server as HttpServer } from 'node:http';
import { distanceKm } from '@kiosk/utilities';
import { positionBody, type Tracking } from '@kiosk/validation';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { Deps } from '../app';
import { STAFF_ACCESS, STAFF_ROLES, type CountryCode, type Vehicle } from '@kiosk/shared-types';
import { AdminUser } from '../models/admin';
import { Job, LocationPing, type JobDoc } from '../models/delivery';
import { Account, Session } from '../models/identity';
import { Business, Order, Rider, Staff, type OrderDoc } from '../models/marketplace';
import { accessOf } from './permissions';
import { openRole } from './accounts';
import { safeEqual } from './crypto';
import { activeJob, dropOf, pickupOf } from './jobs';
import { isClosed } from './orders';
import { jumped, noteOrder, notePosition, whereNow } from './order-record';
import { notify } from './notify';
import { accountRoom, sessionRoom } from './rooms';
import { centres } from './zones';
import { acrossCountries, countryNow, inCountry } from '../country';

/** Straight-line kilometres to road kilometres, and town speeds. */
export const DETOUR = 1.35;
const KMH: Record<Vehicle, number> = { motorbike: 24, tuktuk: 18, bicycle: 12, on_foot: 5, car: 20, van: 17 };
const STOP_MINUTES = 3;
export const NEAR_KM = 0.15;
const STALE = 60_000;
const THROTTLE = 4_000;

export interface Live {
  emit(room: string, event: string, payload: unknown): void;
  /** Ends every live connection in a room. */
  drop(room: string): void;
}
export const silent: Live = { emit: () => undefined, drop: () => undefined };

/** Where an order is, worked out from the rider's last position. */
export async function trackingOf(order: OrderDoc): Promise<Tracking> {
  const [business, job, rider] = await Promise.all([
    Business.findById(order.businessId).orFail(),
    Job.findOne({ 'drops.orderId': order.id, status: { $in: ['accepted', 'picked_up'] } }),
    order.riderId ? Rider.findById(order.riderId) : null,
  ]);
  const centre = await centres();
  const pickup = pickupOf(business, centre);
  const drop = dropOf(order, centre);
  const to = ([lng, lat]: number[]) => ({ lng: lng!, lat: lat! });
  const base = {
    orderId: String(order.id),
    number: order.number,
    status: order.status,
    pickup: to(pickup),
    drop: to(drop),
  };
  if (!job || !rider || isClosed(order.status) || !order.riderId)
    return {
      ...base,
      stage: order.status === 'delivered' ? 'delivered' : 'none',
      rider: null,
      etaMinutes: null,
      progress: order.status === 'delivered' ? 1 : 0,
      live: false,
      simulated: false,
      at: null,
    };

  const collected = job.status === 'picked_up';
  const speed = KMH[rider.vehicle] / DETOUR / 60;
  // Location is sent only while the rider shares it; without it there is no pretend position.
  const at = whereNow(rider) ?? null;
  let from = at ?? (collected ? pickup : null);
  let minutes = 0;
  const go = (point: number[], stop = false) => {
    if (from) minutes += distanceKm(from, point) / speed + (stop ? STOP_MINUTES : 0);
    from = point;
  };
  const goal = collected ? drop : pickup;
  if (collected)
    for (const d of job.drops) {
      if (d.status !== 'waiting') continue;
      const here = d.orderId === order.id;
      go(d.location.coordinates, !here);
      if (here) break;
    }
  else go(pickup);
  const arrived = Boolean(at && distanceKm(at, goal) <= NEAR_KM);
  const whole = Math.max(distanceKm(pickup, drop), 0.1);
  const last = await LocationPing.findOne({ jobId: job.id }).sort({ at: -1 });
  return {
    ...base,
    stage: collected ? (arrived ? 'arrived' : 'on_the_way') : arrived ? 'collecting' : 'to_pickup',
    rider: at ? to(at) : null,
    etaMinutes: at || collected ? (arrived ? 0 : Math.max(1, Math.round(minutes))) : null,
    progress:
      collected && at
        ? Math.min(1, Math.max(0, Math.round((1 - distanceKm(at, drop) / whole) * 100) / 100))
        : 0,
    live: Boolean(at && Date.now() - rider.lastSeenAt!.getTime() < STALE),
    simulated: last?.simulated ?? false,
    at: rider.lastSeenAt?.toISOString() ?? null,
  };
}

const orderRoom = (id: string | string) => `order:${id}`;
/** Riders have a room of their own for each order, so one who hands a job back stops hearing about it at once. */
const riderRoom = (id: string | string, riderId: string) => `order:${id}:rider:${riderId}`;
const ridersRoom = () => `admin:riders:${countryNow()}`;

/** Says only that something moved, so the console asks again, through the same checks as any page. */
const newsRoom = () => `admin:news:${countryNow()}`;
export const changed = (deps: Deps, what: 'order' | 'rider' | 'application'): void =>
  deps.live.emit(newsRoom(), 'admin:changed', { what });

export async function broadcastOrder(deps: Deps, orderId: string): Promise<void> {
  const order = await Order.findById(orderId);
  if (!order) return;
  const tracking = await trackingOf(order);
  deps.live.emit(orderRoom(orderId), 'order:tracking', tracking);
  if (order.riderId) deps.live.emit(riderRoom(orderId, order.riderId), 'order:tracking', tracking);
  deps.live.emit(ridersRoom(), 'admin:tracking', tracking);
}

/** Saves a rider's position and tells everyone allowed to follow it. */
export async function moveRider(
  deps: Deps,
  riderId: string,
  at: { lng: number; lat: number },
  {
    simulated = false,
    mocked = false,
  }: { simulated?: boolean | undefined; mocked?: boolean | undefined } = {},
): Promise<void> {
  if (mocked) return fakePosition(riderId);
  const location = { type: 'Point' as const, coordinates: [at.lng, at.lat] };
  const now = new Date();
  // Offline riders are never tracked. The time filter drops anything faster than the app should send.
  const rider = await Rider.findOneAndUpdate(
    {
      id: riderId,
      status: { $ne: 'offline' },
      $or: [{ lastSeenAt: { $exists: false } }, { lastSeenAt: { $lte: new Date(now.getTime() - THROTTLE) } }],
    },
    { $set: { lastLocation: location, lastSeenAt: now } },
    {},
  );
  if (!rider) return;
  const job = await activeJob(riderId);
  deps.live.emit(ridersRoom(), 'admin:rider', {
    riderId: String(riderId),
    ...at,
    status: rider.status,
    simulated,
  });
  if (!job) return;
  const before = await LocationPing.findOne({ jobId: job.id }).sort({ at: -1 });
  await LocationPing.create({ riderId, jobId: job.id, location, at: now, simulated });
  const jump = before && !simulated && !before.simulated && jumped(before, { at: now, location });
  if (jump)
    await notePosition(
      'gps_jump',
      rider.accountId,
      `${jump.km} km in ${jump.seconds} seconds`,
      job.drops.find((d) => d.status === 'waiting')?.orderId,
    );
  if (
    job.status === 'accepted' &&
    !job.arrivedAt &&
    distanceKm(location.coordinates, job.pickup.coordinates) <= NEAR_KM
  )
    await atTheShop(deps, job, rider.accountId);
  await broadcastJob(deps, job);
}

/** The phone says itself that an app made this position up. It is written down for a person to read, and never shown or used. */
async function fakePosition(riderId: string): Promise<void> {
  const [rider, job] = await Promise.all([Rider.findById(riderId).orFail(), activeJob(riderId)]);
  await notePosition(
    'gps_fake',
    rider.accountId,
    'The phone marked its position as made up',
    job?.drops.find((d) => d.status === 'waiting')?.orderId,
  );
}

/** Waiting pay counts from here, once, and the shop hears that somebody is standing there. */
export async function atTheShop(deps: Deps, job: JobDoc, accountId: string): Promise<void> {
  const first = await Job.updateOne(
    { id: job.id, status: 'accepted', arrivedAt: { $exists: false } },
    { $set: { arrivedAt: new Date() } },
  );
  if (!first.matchedCount) return;
  const waiting = job.drops.filter((d) => d.status === 'waiting');
  for (const d of waiting) await noteOrder(d.orderId, 'arrived', { by: `rider:${accountId}` });
  const work = async () => {
    const orders = await Order.find({ id: { $in: waiting.map((d) => d.orderId) } });
    if (!orders[0]) return;
    await notify(
      deps,
      await orderStaffOf(job.businessId),
      {
        title: 'The rider is here',
        body: `They’ve come for ${orders.map((o) => o.number).join(', ')}.`,
        path: `/business/order/${orders[0].id}`,
      },
      { to: 'business', sms: false },
    );
  };
  deps.background(work(), 'Rider at the shop');
}

/** Everyone in a shop who works on orders. */
export async function orderStaffOf(businessId: string): Promise<string[]> {
  const roles = STAFF_ROLES.filter((r) => STAFF_ACCESS[r].includes('orders'));
  const staff = await Staff.find({ businessId, active: true, staffRole: { $in: roles } });
  return staff.map((s) => s.accountId);
}

export async function broadcastJob(deps: Deps, job: JobDoc): Promise<void> {
  for (const d of job.drops) if (d.status === 'waiting') await broadcastOrder(deps, d.orderId);
}

const token = z.object({ token: z.string().min(20).max(200), kind: z.enum(['app', 'admin']).default('app') });

/** Everything is checked when it happens: a role that has since been closed can't join or send. */
async function person(deps: Deps, socket: Socket) {
  const auth = token.parse(socket.handshake.auth);
  if (auth.kind !== 'app') return null;
  // The key is checked once, when connecting. It is swapped often, so after that the session itself is looked up.
  const { sessionId } = socket.data as { sessionId?: string };
  const now = new Date();
  const session = await Session.findOne({
    ...(sessionId
      ? { id: sessionId }
      : { tokenHash: deps.vault.hash('session', auth.token), accessExpiresAt: { $gt: now } }),
    expiresAt: { $gt: now },
  });
  const account = session && (await acrossCountries(() => Account.findById(session.accountId).exec()));
  if (!session || !account || account.deletion) return null;
  Object.assign(socket.data as object, { sessionId: session.id, country: account.country });
  return {
    sessionId: session.id,
    accountId: account.id,
    role: session.activeRole,
    ...(await inCountry(account.country, () => openRole(account.id, session.activeRole))),
  };
}

/**
 * The admin session cookie never reaches browser scripts, so the console's server asks for one of these
 * instead. It opens a live connection within a minute and nothing else.
 */
export const makeTicket = (deps: Deps, userId: string): string => {
  const claim = `${userId}.${countryNow()}.${Date.now() + 60_000}`;
  return `${claim}.${deps.vault.hash('live-ticket', claim)}`;
};
function readTicket(deps: Deps, ticket: string): { userId: string; country: CountryCode } | null {
  const [userId = '', country = '', until = '', signature = ''] = ticket.split('.');
  const good = safeEqual(signature, deps.vault.hash('live-ticket', `${userId}.${country}.${until}`));
  return good && Number(until) > Date.now() ? { userId, country: country as CountryCode } : null;
}

async function staffMember(deps: Deps, socket: Socket) {
  const auth = token.parse(socket.handshake.auth);
  if (auth.kind !== 'admin') return null;
  const ticket = readTicket(deps, auth.token);
  const user = ticket && (await AdminUser.findById(ticket.userId));
  if (!ticket || !user?.active) return null;
  Object.assign(socket.data as object, { country: ticket.country });
  return user;
}

export async function mayFollow(deps: Deps, socket: Socket, orderId: string): Promise<boolean> {
  if (!/^[0-9a-f]{24}$/.test(orderId)) return false;
  const who = await person(deps, socket);
  if (!who) return false;
  const order = await Order.findById(orderId);
  if (!order) return false;
  if (who.role === 'customer') return order.customerId === who.accountId;
  if (who.role === 'business')
    return (
      order.businessId === who.staff!.businessId && STAFF_ACCESS[who.staff!.staffRole].includes('orders')
    );
  return Boolean(order.riderId === who.riderId!);
}

export function attachSockets(server: HttpServer, deps: Deps): Server {
  const io = new Server(server, {
    path: '/live',
    cors: { origin: deps.env.CORS_ORIGINS },
    maxHttpBufferSize: 10_000,
    serveClient: false,
  });
  deps.live = {
    emit: (room, event, payload) => void io.to(room).emit(event, payload),
    drop: (room) => io.in(room).disconnectSockets(true),
  };

  io.use(async (socket, next) => {
    try {
      const who = await person(deps, socket);
      if (who) await socket.join([sessionRoom(who.sessionId), accountRoom(who.accountId)]);
      if (who || (await staffMember(deps, socket))) return next();
    } catch {
      // Falls through to the same answer for every kind of bad sign-in.
    }
    next(new Error('unauthenticated'));
  });

  io.on('connection', (socket) => {
    const following = new Set<string>();
    // Someone taken off a shop's staff, or who has switched role, stops hearing about its orders.
    const recheck = setInterval(() => {
      for (const id of following)
        void inTheirs(() => mayFollow(deps, socket, id)).then(
          (ok) => ok || leave(id),
          () => leave(id),
        );
    }, 60_000).unref();
    socket.on('disconnect', () => clearInterval(recheck));
    // Set when they connected, from who they are.
    const { country } = socket.data as { country: CountryCode };
    const inTheirs = <T>(work: () => T) => inCountry(country, work);
    const run = (work: () => Promise<boolean>) => (ack?: unknown) =>
      inTheirs(work).then(
        (ok) => typeof ack === 'function' && (ack as (r: object) => void)({ ok }),
        (err: unknown) => {
          deps.logger.warn({ err }, 'Live request failed');
          if (typeof ack === 'function') (ack as (r: object) => void)({ ok: false });
        },
      );

    socket.on('order:follow', (orderId: unknown, ack: unknown) =>
      run(async () => {
        if (typeof orderId !== 'string' || !(await mayFollow(deps, socket, orderId))) return false;
        const order = await Order.findById(orderId).orFail();
        const who = await person(deps, socket);
        await socket.join(who?.role === 'rider' ? riderRoom(orderId, who.riderId!) : orderRoom(orderId));
        following.add(orderId);
        socket.emit('order:tracking', await trackingOf(order));
        return true;
      })(ack),
    );
    const leave = (orderId: string) => {
      following.delete(orderId);
      for (const room of socket.rooms)
        if (room === orderRoom(orderId) || room.startsWith(`${orderRoom(orderId)}:`)) void socket.leave(room);
    };
    socket.on('order:leave', (orderId: unknown) => leave(String(orderId)));

    socket.on('admin:follow', (ack: unknown) =>
      run(async () => {
        const user = await staffMember(deps, socket);
        if (!user || !(await accessOf(user.role)).powers.includes('locate')) return false;
        await socket.join(ridersRoom());
        // The console asks for a new ticket and reconnects, so signing out ends this within minutes.
        setTimeout(() => socket.disconnect(true), 10 * 60_000).unref();
        return true;
      })(ack),
    );

    socket.on('admin:news', (ack: unknown) =>
      run(async () => {
        const user = await staffMember(deps, socket);
        if (!user || !(await accessOf(user.role)).sections.includes('overview')) return false;
        await socket.join(newsRoom());
        setTimeout(() => socket.disconnect(true), 10 * 60_000).unref();
        return true;
      })(ack),
    );

    let last = 0;
    socket.on('rider:location', (raw: unknown, ack: unknown) =>
      run(async () => {
        const at = positionBody.safeParse(raw);
        if (!at.success || Date.now() - last < THROTTLE) return false;
        last = Date.now();
        const who = await person(deps, socket);
        if (who?.role !== 'rider') return false;
        await moveRider(deps, who.riderId!, at.data, at.data);
        return true;
      })(ack),
    );
  });
  return io;
}
