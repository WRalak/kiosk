import { here } from '@kiosk/shared-types';
import { ApiError } from '../http/errors';
import { Zone } from '../models/commerce';

export type ZoneDoc = InstanceType<typeof Zone>;
type At = number[];

/** The middle of a zone: the point staff gave it, or the average of its corners. */
export const centreOf = (zone: { centre?: number[] | null; polygon: { coordinates?: unknown } }): At => {
  if (zone.centre?.length === 2) return zone.centre;
  const corners = (zone.polygon.coordinates as At[][])[0]!.slice(0, -1);
  return [0, 1].map((i) => corners.reduce((sum, c) => sum + c[i]!, 0) / corners.length);
};

const KEEP = 30_000;
const known = new Map<string, { at: number; centres: Map<string, At> }>();
export const forgetZones = (): void => known.clear();

/** Where each estate is, for shops and addresses without a GPS point. */
export async function centres(): Promise<(estate: string) => At> {
  const { code } = here();
  let found = known.get(code);
  if (!found || Date.now() - found.at > KEEP) {
    found = { at: Date.now(), centres: new Map((await Zone.find()).map((z) => [z.estate, centreOf(z)])) };
    if (found.centres.size) known.set(code, found);
  }
  const all = found.centres;
  return (estate) => all.get(estate) ?? all.values().next().value ?? [0, 0];
}

/** The zone with this name, or a refusal. Names come from the app, so they are never trusted to exist. */
export async function zoneNamed(estate: string): Promise<ZoneDoc> {
  const zone = await Zone.findOne({ estate });
  if (!zone) throw new ApiError(400, 'NO_ZONE', 'Choose a neighbourhood from the list.');
  return zone;
}

/** A square around a point, until staff draw the real edges. */
export function squareAround([lng, lat]: At, halfKm: number) {
  const d = halfKm / 111;
  const ring = [
    [lng! - d, lat! - d],
    [lng! + d, lat! - d],
    [lng! + d, lat! + d],
    [lng! - d, lat! + d],
    [lng! - d, lat! - d],
  ];
  return { type: 'Polygon' as const, coordinates: [ring] };
}
