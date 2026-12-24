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

/** Collections that only ever grow. The database role made by "npm run db:role" enforces the same list. */
export const APPEND_ONLY: string[] = [];

/** Applies to records that must never change once written. */
export function appendOnly(schema: Schema, what: string): void {
  APPEND_ONLY.push(schema.get('collection') as string);
  const refuse = () => {
    throw new Error(`${what} can’t be changed or deleted`);
  };
  schema.pre(
    ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete'],
    refuse,
  );
  schema.pre(['deleteOne', 'deleteMany'], refuse);
  schema.pre('save', function () {
    if (!this.isNew) refuse();
  });
}
