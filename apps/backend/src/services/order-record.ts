import type { Actor, OrderEventKind } from '@kiosk/shared-types';
import { distanceKm } from '@kiosk/utilities';
import { actorNow } from '../country';
import type { Tx } from '../db';
import { RiskEvent } from '../models/recipients';
import { OrderEvent } from '../models/trust';

/**
 * The record of an order. The database adds a row by itself for every step and every change of payment; what it can't
 * see, such as where the rider was and which PIN was tried, is added here.
 */
export async function noteOrder(
  orderId: string,
  kind: Exclude<OrderEventKind, 'status' | 'payment'>,
  about: { value?: string | undefined; metres?: number | undefined; by?: `${Actor}:${string}` } = {},
  session?: Tx,
): Promise<void> {
  const [byKind = 'system', by] = (about.by ?? actorNow() ?? 'system').split(':');
  await OrderEvent.create(
    { orderId, kind, value: about.value, metres: about.metres, byKind: byKind as Actor, by },
    { session },
  );
}

/** Further than this from where it should be is worth a look. */
export const FAR_METRES = 500;
export const metresTo = (at: number[] | undefined, to: number[]): number | undefined =>
  at && Math.round(distanceKm(at, to) * 1000);

/** Older than this and nobody is told where the rider is, because they probably aren't there. */
export const TOO_OLD = 5 * 60_000;
/** Where a rider is now. An old position says nothing about where they were when something happened. */
export const whereNow = (rider: {
  lastLocation?: { coordinates: number[] } | null | undefined;
  lastSeenAt?: Date | null | undefined;
}): number[] | undefined =>
  rider.lastLocation && rider.lastSeenAt && Date.now() - rider.lastSeenAt.getTime() < TOO_OLD
    ? rider.lastLocation.coordinates
    : undefined;

/** Nothing on a Kenyan road goes faster than this for long. */
const TOP_KMH = 150;
/** Shorter hops are ordinary GPS noise. */
const LEAST_KM = 1;
/** How far a position is from the last one, when nobody could have got there in that time. */
export function jumped(
  from: { at: Date; location: { coordinates: number[] } },
  to: { at: Date; location: { coordinates: number[] } },
): { km: number; seconds: number } | null {
  const km = distanceKm(from.location.coordinates, to.location.coordinates);
  const seconds = Math.max(1, (to.at.getTime() - from.at.getTime()) / 1000);
  return km > LEAST_KM && km / (seconds / 3600) > TOP_KMH
    ? { km: Math.round(km * 10) / 10, seconds: Math.round(seconds) }
    : null;
}

/** One sign for each stretch of ten minutes, so a phone that keeps losing its place isn't counted a hundred times. */
export async function notePosition(
  kind: 'gps_jump' | 'gps_fake',
  accountId: string,
  detail: string,
  orderId: string | undefined,
): Promise<void> {
  const lately = { $gte: new Date(Date.now() - 600_000) };
  if (await RiskEvent.exists({ accountId, kind, at: lately })) return;
  await RiskEvent.create({ kind, accountId, detail, ...(orderId && { orderId }) });
}
