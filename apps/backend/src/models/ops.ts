import {
  ADMIN_SECTIONS,
  COUNTRY_CODES,
  FAULT_KINDS,
  INCIDENT_LEVELS,
  RIDER_STATUSES,
  ROLES,
  type LaunchCheck,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { list, recordId, ref, rules, stamps, when } from '../database/columns';
import { model } from '../database/model';
import { riders } from './marketplace';

/** Something that broke. Kept two weeks, with numbers that could be a phone or a code taken out. */
export const faults = pgTable(
  'faults',
  {
    id: recordId(),
    kind: text({ enum: FAULT_KINDS }).notNull(),
    /** Groups repeats of one problem. */
    message: text().notNull(),
    detail: text(),
    /** Search the log for it. */
    requestId: text(),
    version: text(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('faults', t), index().on(t.kind, t.at.desc())],
);
export const Fault = model(faults, { expires: ['at', 14 * 86_400] });

/** One day of one version of one app, added up from what phones report. Nothing about whose they are. */
export const appStarts = pgTable(
  'app_starts',
  {
    id: recordId(),
    day: when().notNull(),
    app: text({ enum: ROLES }),
    platform: text({ enum: ['android', 'ios'] }).notNull(),
    version: text().notNull(),
    starts: integer().notNull().default(0),
    broke: integer().notNull().default(0),
    timed: integer().notNull().default(0),
    within3s: integer().notNull().default(0),
    requests: integer().notNull().default(0),
    failures: integer().notNull().default(0),
  },
  (t) => [
    ...rules('app_starts', t),
    unique('app_starts_one_a_day').on(t.day, t.app, t.platform, t.version).nullsNotDistinct(),
  ],
);
export const AppDay = model(appStarts, { expires: ['day', 90 * 86_400] });

/** A problem that needs a person. Opened and closed by the monitor. */
export const incidents = pgTable(
  'incidents',
  {
    id: recordId(),
    key: text().notNull(),
    level: text({ enum: INCIDENT_LEVELS }).notNull(),
    title: text().notNull(),
    detail: text().notNull(),
    section: text({ enum: ADMIN_SECTIONS }).notNull(),
    open: boolean().notNull().default(true),
    openedAt: when().notNull(),
    closedAt: when(),
    toldAt: when(),
  },
  (t) => [
    ...rules('incidents', t),
    uniqueIndex('incidents_one_open')
      .on(t.key)
      .where(sql`${t.open}`),
    index().on(t.openedAt.desc()),
  ],
);
export const Incident = model(incidents, { expires: ['closedAt', 90 * 86_400] });

/** Whether a country is open, and who signed for each thing that had to be right first. */
export const countries = pgTable(
  'countries',
  {
    id: text({ enum: COUNTRY_CODES }).primaryKey(),
    open: boolean().notNull().default(false),
    checks: list<{ check: LaunchCheck; note: string; by: string; at: Date }>('at'),
    openedAt: when(),
    openedBy: text(),
    ...stamps,
  },
  (t) => rules('countries', t),
);
export const CountryState = model(countries);

/** When a rider went online, on a delivery and offline. Written by the database itself, so nothing is missed. */
export const riderShifts = pgTable(
  'rider_shifts',
  {
    id: recordId(),
    riderId: ref(() => riders.id).notNull(),
    status: text({ enum: RIDER_STATUSES }).notNull(),
    at: when().notNull(),
  },
  (t) => [...rules('rider_shifts', t), index().on(t.riderId, t.at.desc()), index().on(t.at)],
);
export const RiderShift = model(riderShifts, { expires: ['at', 180 * 86_400] });

/** The first time each version of the API started. */
export const releases = pgTable('releases', {
  id: text().primaryKey(),
  startedAt: when().notNull(),
});
export const Release = model(releases);
