import { PROMOTION_TYPES, STOCK_REASONS } from '@kiosk/shared-types';
import { model, Schema } from 'mongoose';
import { countryField, perCountry } from '../country';
import { appendOnly, ksh, point } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

const promotionSchema = new Schema(
  {
    ...countryField,
    /** Missing for KIOSK's own promotions, which KIOSK pays for. */
    businessId: ref('Business', false),
    name: { type: String, required: true },
    /** Missing for offers that apply by themselves. */
    code: { type: String, uppercase: true },
    type: { type: String, enum: PROMOTION_TYPES, required: true },
    /** Percent, shillings off, or the deal price. Unused for buy-one-get-one and free delivery. */
    value: { type: Number, required: true, min: 0, default: 0 },
    productIds: [ref('Product')],
    minSpend: ksh({ default: 0 }),
    estates: [String],
    firstOrderOnly: { type: Boolean, required: true, default: false },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    active: { type: Boolean, required: true, default: true },
    budget: ksh({ required: false }),
    /** The most one order can save. */
    maxDiscount: ksh({ required: false }),
    maxUses: { type: Number, min: 1 },
    perCustomer: { type: Number, min: 1 },
    spent: ksh({ default: 0 }),
    redemptions: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
);
promotionSchema.index(
  { country: 1, code: 1 },
  { unique: true, partialFilterExpression: { code: { $exists: true }, active: true } },
);
promotionSchema.index({ businessId: 1, active: 1 });
perCountry(promotionSchema);
export const Promotion = model('Promotion', promotionSchema);
export type PromotionDoc = InstanceType<typeof Promotion>;

/** One row per phone per first-order code. The phone is a keyed hash, so it outlives the account safely. */
const promotionUseSchema = new Schema(
  {
    ...countryField,
    promotionId: ref('Promotion'),
    phoneHash: { type: String, required: true },
    orderId: ref('Order'),
  },
  { timestamps: true, collection: 'promotionUses' },
);
promotionUseSchema.index({ promotionId: 1, phoneHash: 1 }, { unique: true });
perCountry(promotionUseSchema);
export const PromotionUse = model('PromotionUse', promotionUseSchema);

const stockMoveSchema = new Schema(
  {
    ...countryField,
    productId: ref('Product'),
    businessId: ref('Business'),
    change: { type: Number, required: true },
    reason: { type: String, enum: [...STOCK_REASONS, 'order', 'counter'], required: true },
    balance: { type: Number, required: true, min: 0 },
    by: ref('Account'),
  },
  { timestamps: true, collection: 'stockMoves' },
);
stockMoveSchema.index({ businessId: 1, createdAt: -1 });
appendOnly(stockMoveSchema, 'Stock history');
perCountry(stockMoveSchema);
export const StockMove = model('StockMove', stockMoveSchema);

const addressSchema = new Schema(
  {
    ...countryField,
    accountId: { ...ref('Account'), index: true },
    label: { type: String, required: true },
    estate: { type: String, required: true },
    /** Copied from the estate's zone, so an old address still reads right if zones change. */
    city: { type: String },
    region: { type: String },
    street: { type: String },
    /** How people find it: "opposite the supermarket". The one thing every address must have. */
    landmark: { type: String, required: true },
    building: { type: String, default: '' },
    house: { type: String },
    directions: { type: String },
    /** Whoever is at the door, if it isn't the person ordering. */
    phone: { type: String },
    location: { type: point },
  },
  { timestamps: true },
);
perCountry(addressSchema);
export const Address = model('Address', addressSchema);

const favouriteSchema = new Schema(
  {
    ...countryField,
    accountId: ref('Account'),
    businessId: ref('Business'),
  },
  { timestamps: true },
);
favouriteSchema.index({ accountId: 1, businessId: 1 }, { unique: true });
perCountry(favouriteSchema);
export const Favourite = model('Favourite', favouriteSchema);

const zoneSchema = new Schema(
  {
    ...countryField,
    estate: { type: String, required: true },
    city: { type: String, required: true, default: 'Mombasa' },
    region: { type: String, required: true, default: 'Mombasa' },
    /** Used for distances when a shop or customer has no GPS point. */
    centre: { type: [Number] },
    polygon: {
      type: new Schema(
        {
          type: { type: String, enum: ['Polygon'], required: true },
          coordinates: { type: [[[Number]]], required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    deliveryFee: ksh(),
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);
zoneSchema.index({ country: 1, estate: 1 }, { unique: true });
zoneSchema.index({ polygon: '2dsphere' });
perCountry(zoneSchema);
export const Zone = model('Zone', zoneSchema);

const counterSchema = new Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true },
});
export const Counter = model('Counter', counterSchema);
