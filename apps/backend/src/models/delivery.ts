import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  country,
  decimal,
  list,
  money,
  point,
  recordId,
  ref,
  rules,
  stamps,
  when,
  words,
  type Point,
} from '../database/columns';
import { model, type Doc } from '../database/model';
import { accounts } from './identity';
import { businesses, riders } from './marketplace';

export interface Drop {
  orderId: string;
  estate: string;
  location: Point;
  collectCash: number;
  items: number;
  status: 'waiting' | 'delivered' | 'failed' | 'cancelled';
  proof?: 'pin' | 'photo' | undefined;
  failReason?: string | undefined;
  failNote?: string | undefined;
  doneAt?: Date | undefined;
}

/** One trip: a pickup and up to three drops on the way. */
export const jobs = pgTable(
  'jobs',
  {
    id: recordId(),
    country: country(),
    businessId: ref((): AnyPgColumn => businesses.id).notNull(),
    pickup: point().notNull(),
    estate: text().notNull(),
    drops: list<Drop>('doneAt'),
    distanceKm: decimal().notNull(),
    /** What the rider was shown when it was offered; recalculated from what happened when it ends. */
    earnings: money().notNull(),
    earningLines: list<{ label: string; amount: number }>(),
    status: text({ enum: ['offered', 'accepted', 'picked_up', 'completed', 'cancelled'] })
      .notNull()
      .default('offered'),
    riderId: ref((): AnyPgColumn => riders.id),
    declinedBy: words(),
    acceptedAt: when(),
    arrivedAt: when(),
    pickedUpAt: when(),
    finishedAt: when(),
    review: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('jobs', t, { distance_not_negative: sql`distance_km >= 0` }),
    // A rider does one job at a time, and an order is on one live job at a time.
    uniqueIndex('jobs_one_active')
      .on(t.riderId)
      .where(sql`${t.status} in ('accepted', 'picked_up')`),
    index().on(t.businessId),
    index().on(t.status, t.createdAt),
    index().on(t.riderId, t.createdAt.desc()),
    index().using('gin', t.drops.op('jsonb_path_ops')),
  ],
);
export const Job = model(jobs);
export type JobDoc = Doc<typeof jobs>;

export const locationPings = pgTable(
  'location_pings',
  {
    id: recordId(),
    riderId: ref((): AnyPgColumn => riders.id).notNull(),
    jobId: ref(() => jobs.id).notNull(),
    location: point().notNull(),
    simulated: boolean().notNull().default(false),
    at: when().notNull(),
  },
  (t) => [index().on(t.jobId, t.at), index().on(t.at)],
);
export const LocationPing = model(locationPings, {
  expires: ['at', 30 * 86_400],
  // Where the rider went is evidence for as long as people disagree about that trip.
  unless: sql`exists (select 1 from jobs j join tickets d on d.kind in ('dispute', 'appeal') and d.status = 'open'
    and j.drops @> jsonb_build_array(jsonb_build_object('orderId', d.order_id)) where j.id = location_pings.job_id)`,
});

/** Every file someone was allowed to send. Only its owner can attach it to anything. */
export const uploads = pgTable(
  'uploads',
  {
    id: recordId(),
    key: text().notNull().unique(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    purpose: text({ enum: ['document', 'product', 'proof', 'evidence'] }).notNull(),
    contentType: text().notNull(),
    size: integer().notNull(),
    attached: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [...rules('uploads', t), index().on(t.accountId)],
);
export const Upload = model(uploads);
