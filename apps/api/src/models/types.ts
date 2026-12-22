import { Schema } from 'mongoose';

/** Whole shillings. Mongoose refuses fractions, so a float can never be stored. */
export const ksh = (extra: object = {}) => ({
  type: Number,
  required: true,
  min: 0,
  validate: { validator: Number.isSafeInteger, message: 'Money must be whole shillings' },
  ...extra,
});

export const point = new Schema(
  {
    type: { type: String, enum: ['Point'], required: true, default: 'Point' },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

export const document = new Schema(
  {
    type: { type: String, required: true },
    fileKey: { type: String, required: true },
    verified: { type: Boolean, required: true, default: false },
    expiresAt: { type: Date },
  },
  { _id: false },
);
