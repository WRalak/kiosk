import { GRANT_STATUSES, LANGUAGE_CODES, ROLES, STAFF_ROLES } from '@kiosk/shared-types';
import { model, Schema, type InferSchemaType, type Types } from 'mongoose';
import { countryField, perCountry } from '../country';

type Doc<S> = InferSchemaType<S> & { _id: Types.ObjectId };
const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

const accountSchema = new Schema(
  {
    ...countryField,
    /** With the country's prefix, such as 254712345678. Replaced by a tombstone when the account is deleted, which frees the number. */
    phone: { type: String, required: true, unique: true },
    name: { type: String, default: '' },
    email: { type: String },
    /** For messages KIOSK sends. The app keeps its own choice. */
    language: { type: String, enum: LANGUAGE_CODES, required: true, default: 'en' },
    /** KIOSK credit in shillings, for orders only. `creditMoves` explains every change. */
    credit: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    referralCode: { type: String },
    /** For a session that isn't tied to one app. */
    activeRole: { type: String, enum: ROLES, required: true, default: 'customer' },
    deletion: new Schema(
      {
        requestedAt: { type: Date, required: true },
        purgeAfter: { type: Date, required: true },
        purgedAt: { type: Date },
      },
      { _id: false },
    ),
  },
  { timestamps: true },
);
accountSchema.index(
  { referralCode: 1 },
  { unique: true, partialFilterExpression: { referralCode: { $exists: true } } },
);
accountSchema.index({ 'deletion.purgeAfter': 1 }, { sparse: true });
perCountry(accountSchema);
export const Account = model('Account', accountSchema);
export type AccountDoc = Doc<typeof accountSchema>;

const roleGrantSchema = new Schema(
  {
    ...countryField,
    accountId: ref('Account'),
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: GRANT_STATUSES, required: true },
    businessId: ref('Business', false),
    staffRole: { type: String, enum: STAFF_ROLES },
    riderId: ref('Rider', false),
    note: { type: String },
    decidedBy: ref('AdminUser', false),
    decidedAt: { type: Date },
  },
  { timestamps: true, collection: 'roleGrants' },
);
roleGrantSchema.index({ accountId: 1, role: 1 }, { unique: true });
roleGrantSchema.index({ role: 1, status: 1, updatedAt: 1 });
perCountry(roleGrantSchema);
export const RoleGrant = model('RoleGrant', roleGrantSchema);
export type RoleGrantDoc = Doc<typeof roleGrantSchema>;

const otpCodeSchema = new Schema(
  {
    phone: { type: String, required: true, unique: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true, expires: 0 },
    lastSentAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'otpCodes' },
);
export const OtpCode = model('OtpCode', otpCodeSchema);

const sessionSchema = new Schema(
  {
    /** The access key now in use. It stops at `accessExpiresAt`; the session itself at `expiresAt`. */
    tokenHash: { type: String, required: true, unique: true },
    accessExpiresAt: { type: Date, required: true },
    refreshHash: { type: String, required: true },
    /** The refresh key that made the current pair, still good until the pair is used: the answer may be lost. */
    parentHash: { type: String },
    used: { type: Boolean, required: true, default: false },
    /** Refresh keys that must never be seen again. One coming back means somebody copied it. */
    spent: { type: [String], default: [] },
    accountId: { ...ref('Account'), index: true },
    activeRole: { type: String, enum: ROLES, required: true },
    /** The app it was started in. Its role is then `activeRole`, and can't be changed. */
    app: { type: String, enum: ROLES },
    expiresAt: { type: Date, required: true, expires: 0 },
    device: { type: String },
    /** This app's address for notifications on this phone, so signing out here stops them here. */
    pushToken: { type: String },
  },
  { timestamps: true },
);
sessionSchema.index({ refreshHash: 1 }, { unique: true, sparse: true });
sessionSchema.index({ parentHash: 1 }, { sparse: true });
sessionSchema.index({ spent: 1 });
export const Session = model('Session', sessionSchema);
export type SessionDoc = Doc<typeof sessionSchema>;

/**
 * What happened when people signed in, kept to spot abuse. Numbers, devices and addresses are stored only as
 * keyed hashes, and each row deletes itself.
 */
const signInEventSchema = new Schema(
  {
    kind: { type: String, enum: ['sent', 'verified', 'wrong_code', 'refused'], required: true },
    phoneHash: { type: String, required: true },
    /** A random id the app makes for itself. Missing on the website. */
    deviceHash: { type: String },
    ipHash: { type: String, required: true },
    reason: { type: String },
    at: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'signInEvents', versionKey: false },
);
signInEventSchema.index({ phoneHash: 1, at: -1 });
signInEventSchema.index({ deviceHash: 1, at: -1 }, { sparse: true });
signInEventSchema.index({ ipHash: 1, at: -1 });
signInEventSchema.index({ kind: 1, at: -1 });
export const SignInEvent = model('SignInEvent', signInEventSchema);

/** Counters shared by every API server, so limits hold however many are running. */
const rateLimitSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { collection: 'rateLimits' },
);
export const RateLimit = model('RateLimit', rateLimitSchema);
