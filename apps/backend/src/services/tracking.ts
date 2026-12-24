import type { Server as HttpServer } from 'node:http';
import { distanceKm } from '@kiosk/utilities';
import { coordinates, type Tracking } from '@kiosk/validation';
import { Types } from 'mongoose';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { Deps } from '../app';
import { ADMIN_ACCESS, STAFF_ACCESS, type CountryCode, type Vehicle } from '@kiosk/shared-types';
import { AdminUser } from '../models/admin';
import { Job, LocationPing, type JobDoc } from '../models/delivery';
import { Account, Session } from '../models/identity';
import { Business, Order, Rider, type OrderDoc } from '../models/marketplace';
import { openRole } from './accounts';
import { safeEqual } from './crypto';
import { activeJob, dropOf, pickupOf } from './jobs';
import { isClosed } from './orders';
import { centres } from './zones';
import { acrossCountries, countryNow, inCountry } from '../country';

/** Straight-line kilometres to road kilometres, and town speeds. */
const DETOUR = 1.35;
const KMH: Record<Vehicle, number> = { motorbike: 24, tuktuk: 18, bicycle: 12, car: 20, van: 17 };
const STOP_MINUTES = 3;
const NEAR_KM = 0.15;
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
    Job.findOne({ 'drops.orderId': order._id, status: { $in: ['accepted', 'picked_up'] } }),
    order.riderId ? Rider.findById(order.riderId) : null,
  ]);
  const centre = await centres();
  const pickup = pickupOf(business, centre);
  const drop = dropOf(order, centre);
  const to = ([lng, lat]: number[]) => ({ lng: lng!, lat: lat! });
  const base = {
    orderId: String(order._id),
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
  const fresh = rider.lastLocation && rider.lastSeenAt && Date.now() - rider.lastSeenAt.getTime() < 5 * STALE;
  const at = fresh ? rider.lastLocation!.coordinates : null;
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
      const here = d.orderId.equals(order._id);
      go(d.location.coordinates, !here);
      if (here) break;
    }
  else go(pickup);
  const arrived = Boolean(at && distanceKm(at, goal) <= NEAR_KM);
  const whole = Math.max(distanceKm(pickup, drop), 0.1);
  const last = await LocationPing.findOne({ jobId: job._id }).sort({ at: -1 });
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

const orderRoom = (id: Types.ObjectId | string) => `order:${id}`;
/** Riders have a room of their own for each order, so one who hands a job back stops hearing about it at once. */
const riderRoom = (id: Types.ObjectId | string, riderId: Types.ObjectId) => `order:${id}:rider:${riderId}`;
export const sessionRoom = (id: Types.ObjectId) => `session:${id}`;
export const accountRoom = (id: Types.ObjectId) => `account:${id}`;
const ridersRoom = () => `admin:riders:${countryNow()}`;

export async function broadcastOrder(deps: Deps, orderId: Types.ObjectId): Promise<void> {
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
  riderId: Types.ObjectId,
  at: { lng: number; lat: number },
  simulated = false,
): Promise<void> {
  const location = { type: 'Point' as const, coordinates: [at.lng, at.lat] };
  const now = new Date();
  // Offline riders are never tracked. The time filter drops anything faster than the app should send.
  const rider = await Rider.findOneAndUpdate(
    {
      _id: riderId,
      status: { $ne: 'offline' },
      $or: [{ lastSeenAt: { $exists: false } }, { lastSeenAt: { $lte: new Date(now.getTime() - THROTTLE) } }],
    },
    { $set: { lastLocation: location, lastSeenAt: now } },
    { returnDocument: 'after' },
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
  await LocationPing.create({ riderId, jobId: job._id, location, at: now, simulated });
  if (
    job.status === 'accepted' &&
    !job.arrivedAt &&
    distanceKm(location.coordinates, job.pickup.coordinates) <= NEAR_KM
  )
    await Job.updateOne({ _id: job._id, arrivedAt: { $exists: false } }, { $set: { arrivedAt: now } });
  await broadcastJob(deps, job);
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
  const { sessionId } = socket.data as { sessionId?: Types.ObjectId };
  const now = new Date();
  const session = await Session.findOne({
    ...(sessionId
      ? { _id: sessionId }
      : { tokenHash: deps.vault.hash('session', auth.token), accessExpiresAt: { $gt: now } }),
    expiresAt: { $gt: now },
  });
  const account = session && (await acrossCountries(() => Account.findById(session.accountId).exec()));
  if (!session || !account || account.deletion) return null;
  Object.assign(socket.data as object, { sessionId: session._id, country: account.country });
  return {
    sessionId: session._id,
    accountId: account._id,
    role: session.activeRole,
    ...(await inCountry(account.country, () => openRole(account._id, session.activeRole))),
  };
}

/**
 * The admin session cookie never reaches browser scripts, so the console's server asks for one of these
 * instead. It opens a live connection within a minute and nothing else.
 */
export const makeTicket = (deps: Deps, userId: Types.ObjectId): string => {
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
  if (!Types.ObjectId.isValid(orderId)) return false;
  const who = await person(deps, socket);
  if (!who) return false;
  const order = await Order.findById(orderId);
  if (!order) return false;
  if (who.role === 'customer') return order.customerId.equals(who.accountId);
  if (who.role === 'business')
    return (
      order.businessId.equals(who.staff!.businessId) && STAFF_ACCESS[who.staff!.staffRole].includes('orders')
    );
  return Boolean(order.riderId?.equals(who.riderId!));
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
        const access = user ? ADMIN_ACCESS[user.role] : [];
        if (!access.includes('orders') && !access.includes('riders')) return false;
        await socket.join(ridersRoom());
        // The console asks for a new ticket and reconnects, so signing out ends this within minutes.
        setTimeout(() => socket.disconnect(true), 10 * 60_000).unref();
        return true;
      })(ack),
    );

    let last = 0;
    socket.on('rider:location', (raw: unknown, ack: unknown) =>
      run(async () => {
        const at = coordinates.safeParse(raw);
        if (!at.success || Date.now() - last < THROTTLE) return false;
        last = Date.now();
        const who = await person(deps, socket);
        if (who?.role !== 'rider') return false;
        await moveRider(deps, who.riderId!, at.data);
        return true;
      })(ack),
    );
  });
  return io;
}
