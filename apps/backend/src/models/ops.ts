import {
  COUNTRY_CODES,
  FAULT_KINDS,
  LAUNCH_CHECKS,
  INCIDENT_LEVELS,
  ADMIN_SECTIONS,
  ROLES,
} from '@kiosk/shared-types';
import { model, Schema } from 'mongoose';

/** Something that broke. Kept two weeks, with numbers that could be a phone or a code taken out. */
const faultSchema = new Schema(
  {
    kind: { type: String, enum: FAULT_KINDS, required: true },
    /** Groups repeats of one problem. */
    message: { type: String, required: true },
    detail: { type: String },
    /** Search the log for it. */
    requestId: { type: String },
    version: { type: String },
    at: { type: Date, required: true, default: () => new Date(), expires: 14 * 86_400 },
  },
  { versionKey: false },
);
faultSchema.index({ kind: 1, at: -1 });
export const Fault = model('Fault', faultSchema);

/** One day of one version of one app, added up from what phones report. Nothing about whose they are. */
const appDaySchema = new Schema(
  {
    day: { type: Date, required: true, expires: 90 * 86_400 },
    app: { type: String, enum: ROLES, default: null },
    platform: { type: String, enum: ['android', 'ios'], required: true },
    version: { type: String, required: true },
    starts: { type: Number, required: true, default: 0 },
    broke: { type: Number, required: true, default: 0 },
    timed: { type: Number, required: true, default: 0 },
    within3s: { type: Number, required: true, default: 0 },
    requests: { type: Number, required: true, default: 0 },
    failures: { type: Number, required: true, default: 0 },
  },
  { versionKey: false, collection: 'appStarts' },
);
appDaySchema.index({ day: 1, app: 1, platform: 1, version: 1 }, { unique: true, name: 'one_a_day' });
export const AppDay = model('AppDay', appDaySchema);

/** A problem that needs a person. Opened and closed by the monitor. */
const incidentSchema = new Schema(
  {
    key: { type: String, required: true },
    level: { type: String, enum: INCIDENT_LEVELS, required: true },
    title: { type: String, required: true },
    detail: { type: String, required: true },
    section: { type: String, enum: ADMIN_SECTIONS, required: true },
    open: { type: Boolean, required: true, default: true },
    openedAt: { type: Date, required: true },
    closedAt: { type: Date, expires: 90 * 86_400 },
    toldAt: { type: Date },
  },
  { versionKey: false },
);
incidentSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { open: true }, name: 'one_open' });
incidentSchema.index({ openedAt: -1 });
export const Incident = model('Incident', incidentSchema);

/** Whether a country is open, and who signed for each thing that had to be right first. */
const countrySchema = new Schema(
  {
    _id: { type: String, enum: COUNTRY_CODES, required: true },
    open: { type: Boolean, required: true, default: false },
    checks: [
      new Schema(
        {
          check: { type: String, enum: LAUNCH_CHECKS, required: true },
          note: { type: String, required: true },
          by: { type: String, required: true },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
    ],
    openedAt: { type: Date },
    openedBy: { type: String },
  },
  { timestamps: true, versionKey: false },
);
export const CountryState = model('CountryState', countrySchema, 'countries');
