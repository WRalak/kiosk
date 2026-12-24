import { FAIL_REASON_KEYS } from '@kiosk/shared-types';
import { model, Schema } from 'mongoose';
import { countryField, perCountry } from '../country';
import { ksh, point } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

/** One trip: a pickup and up to three drops on the way. */
const jobSchema = new Schema(
  {
    ...countryField,
    businessId: { ...ref('Business'), index: true },
    pickup: { type: point, required: true },
    estate: { type: String, required: true },
    drops: [
      new Schema(
        {
          orderId: ref('Order'),
          estate: { type: String, required: true },
          location: { type: point, required: true },
          collectCash: ksh({ default: 0 }),
          items: { type: Number, required: true, default: 1, min: 0 },
          status: {
            type: String,
            enum: ['waiting', 'delivered', 'failed', 'cancelled'],
            required: true,
            default: 'waiting',
          },
          proof: { type: String, enum: ['pin', 'photo'] },
          failReason: { type: String, enum: FAIL_REASON_KEYS },
          failNote: { type: String },
          doneAt: { type: Date },
        },
        { _id: false },
      ),
    ],
    distanceKm: { type: Number, required: true, min: 0 },
    /** What the rider was shown when it was offered; recalculated from what happened when it ends. */
    earnings: ksh(),
    earningLines: [new Schema({ label: String, amount: ksh() }, { _id: false })],
    status: {
      type: String,
      enum: ['offered', 'accepted', 'picked_up', 'completed', 'cancelled'],
      required: true,
      default: 'offered',
    },
    riderId: ref('Rider', false),
    declinedBy: [ref('Rider')],
    acceptedAt: { type: Date },
    arrivedAt: { type: Date },
    pickedUpAt: { type: Date },
    finishedAt: { type: Date },
    review: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
// A rider does one job at a time, and an order is on one live job at a time.
jobSchema.index(
  { riderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['accepted', 'picked_up'] }, riderId: { $exists: true } },
    name: 'one_active',
  },
);
jobSchema.index({ status: 1, createdAt: 1 });
jobSchema.index({ riderId: 1, createdAt: -1 });
jobSchema.index({ 'drops.orderId': 1 });
perCountry(jobSchema);
export const Job = model('Job', jobSchema);
export type JobDoc = InstanceType<typeof Job>;

const pingSchema = new Schema(
  {
    riderId: ref('Rider'),
    jobId: ref('Job'),
    location: { type: point, required: true },
    simulated: { type: Boolean, required: true, default: false },
    at: { type: Date, required: true, expires: 30 * 86_400 },
  },
  { collection: 'locationPings', versionKey: false },
);
pingSchema.index({ jobId: 1, at: 1 });
export const LocationPing = model('LocationPing', pingSchema);

/** Every file someone was allowed to send. Only its owner can attach it to anything. */
const uploadSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    accountId: { ...ref('Account'), index: true },
    purpose: { type: String, enum: ['document', 'product', 'proof'], required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    attached: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
export const Upload = model('Upload', uploadSchema);
