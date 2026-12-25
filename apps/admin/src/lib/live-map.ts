import type { AdminLiveDelivery, Tracking } from '@kiosk/validation';

/** After this a position is said to be old, and after the second it is no longer drawn, as on the server. */
export const AGING = 60_000;
export const TOO_OLD = 5 * AGING;

export const STAGE: Record<Tracking['stage'], string> = {
  none: 'Waiting',
  to_pickup: 'Going to the shop',
  collecting: 'At the shop',
  on_the_way: 'On the way',
  arrived: 'At the customer',
  delivered: 'Delivered',
};
export type RiderState = 'available' | 'collecting' | 'delivering' | 'delayed';
export const riderState = (d: Pick<AdminLiveDelivery, 'dueAt' | 'tracking'>, now: number): RiderState =>
  now > Date.parse(d.dueAt)
    ? 'delayed'
    : ['on_the_way', 'arrived'].includes(d.tracking.stage)
      ? 'delivering'
      : 'collecting';
/** How sure the map may be about a position. Nobody is drawn where they were more than five minutes ago. */
export const freshness = (at: string | null, now: number): 'now' | 'old' | 'gone' => {
  const age = at ? now - Date.parse(at) : Infinity;
  return age <= AGING ? 'now' : age <= TOO_OLD ? 'old' : 'gone';
};

export interface View {
  lng: number;
  lat: number;
  /** Units of the drawing for each degree. */
  scale: number;
}
/** The view that holds every point, with room around it. One point alone isn't enlarged without end. */
export function fit(points: readonly (readonly [number, number])[], width: number, height: number): View {
  if (!points.length) return { lng: 0, lat: 0, scale: 5000 };
  const [lngs, lats] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [west, east, south, north] = [
    Math.min(...lngs),
    Math.max(...lngs),
    Math.min(...lats),
    Math.max(...lats),
  ];
  return {
    lng: (west + east) / 2,
    lat: (south + north) / 2,
    scale: Math.min(
      (width * 0.86) / Math.max(east - west, 0.01),
      (height * 0.8) / Math.max(north - south, 0.01),
    ),
  };
}
export const zoom = (v: View, by: number): View => ({
  ...v,
  scale: Math.min(400_000, Math.max(800, v.scale * by)),
});
/** Moves the view by part of the drawing. */
export const pan = (v: View, dx: number, dy: number): View => ({
  ...v,
  lng: v.lng - dx / v.scale,
  lat: v.lat + dy / v.scale,
});
