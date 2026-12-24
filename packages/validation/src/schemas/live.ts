import { z } from 'zod';
import { ORDER_STATUSES } from '@kiosk/shared-types';
import { isoDate, objectId } from './common';

const at = z.object({ lng: z.number(), lat: z.number() });
export const TRACKING_STAGES = [
  'none',
  'to_pickup',
  'collecting',
  'on_the_way',
  'arrived',
  'delivered',
] as const;
export const tracking = z.object({
  orderId: objectId,
  number: z.string(),
  status: z.enum(ORDER_STATUSES),
  stage: z.enum(TRACKING_STAGES),
  pickup: at,
  drop: at,
  /** Null when the rider isn't sharing their location. */
  rider: at.nullable(),
  etaMinutes: z.number().int().nullable(),
  progress: z.number().min(0).max(1),
  /** A position from the last minute. */
  live: z.boolean(),
  simulated: z.boolean(),
  at: isoDate.nullable(),
});
export type Tracking = z.infer<typeof tracking>;
