import { coordinates } from '@kiosk/validation';
import type { z } from 'zod';

export type Pin = z.infer<typeof coordinates>;
const N = '(-?\\d{1,3}\\.\\d+)';
/** Where each kind of link keeps the place itself, before the ones that only say where the map was looking. */
const SHAPES = [
  new RegExp(`!3d${N}!4d${N}`),
  new RegExp(`[?&](?:q|query|ll|daddr|destination)=(?:loc:)?${N},\\s*\\+?${N}`),
  new RegExp(`geo:${N},${N}`),
  new RegExp(`@${N},${N}`),
  new RegExp(`^\\s*${N}\\s*,\\s*${N}\\s*$`),
];

/** The place in a location someone shared, such as WhatsApp's or a Google Maps link. Null if it holds none. */
export function readPin(text: string): Pin | null {
  let plain = text;
  try {
    plain = decodeURIComponent(text);
  } catch {
    // A stray % is no reason to give up.
  }
  for (const shape of SHAPES) {
    const [, lat, lng] = shape.exec(plain) ?? [];
    const found = coordinates.safeParse({ lat: Number(lat), lng: Number(lng) });
    if (lat && found.success) return found.data;
  }
  return null;
}
