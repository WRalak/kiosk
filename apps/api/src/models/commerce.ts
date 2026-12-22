import { ESTATES, PROMOTION_TYPES, STOCK_REASONS } from '@kiosk/shared';
import { model, Schema } from 'mongoose';
import { ksh, point } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

const promotionSchema = new Schema(
  {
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
    estates: [{ type: String, enum: ESTATES }],
    firstOrderOnly: { type: Boolean, required: true, default: false },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    active: { type: Boolean, required: true, default: true },
    budget: ksh({ required: false }),
    spent: ksh({ default: 0 }),
    redemptions: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
);
promotionSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { code: { $exists: true }, active: true } },
);
promotionSchema.index({ businessId: 1, active: 1 });
export const Promotion = model('Promotion', promotionSchema);
export type PromotionDoc = InstanceType<typeof Promotion>;

/** One row per phone per first-order code. The phone is a keyed hash, so it outlives the account safely. */
const promotionUseSchema = new Schema(
  { promotionId: ref('Promotion'), phoneHash: { type: String, required: true }, orderId: ref('Order') },
  { timestamps: true, collection: 'promotionUses' },
);
promotionUseSchema.index({ promotionId: 1, phoneHash: 1 }, { unique: true });
export const PromotionUse = model('PromotionUse', promotionUseSchema);

const stockMoveSchema = new Schema(
  {
    productId: ref('Product'),
    businessId: ref('Business'),
    change: { type: Number, required: true },
    reason: { type: String, enum: [...STOCK_REASONS, 'order'], required: true },
    balance: { type: Number, required: true, min: 0 },
    by: ref('Account'),
  },
  { timestamps: true, collection: 'stockMoves' },
);
stockMoveSchema.index({ businessId: 1, createdAt: -1 });
export const StockMove = model('StockMove', stockMoveSchema);

const addressSchema = new Schema(
  {
    accountId: { ...ref('Account'), index: true },
    label: { type: String, required: true },
    estate: { type: String, enum: ESTATES, required: true },
    landmark: { type: String, required: true },
    building: { type: String, required: true },
    location: { type: point },
  },
  { timestamps: true },
);
export const Address = model('Address', addressSchema);

const favouriteSchema = new Schema(
  { accountId: ref('Account'), businessId: ref('Business') },
  { timestamps: true },
);
favouriteSchema.index({ accountId: 1, businessId: 1 }, { unique: true });
export const Favourite = model('Favourite', favouriteSchema);

const zoneSchema = new Schema(
  {
    estate: { type: String, enum: ESTATES, required: true, unique: true },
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
zoneSchema.index({ polygon: '2dsphere' });
export const Zone = model('Zone', zoneSchema);

/** Platform rules staff can change. One document. */
const settingsSchema = new Schema(
  {
    _id: { type: String, required: true },
    riderFirstDrop: ksh({ default: 150 }),
    riderExtraDrop: ksh({ default: 130 }),
    riderFailedDrop: ksh({ default: 60 }),
  },
  { timestamps: true, collection: 'settings' },
);
export const Settings = model('Settings', settingsSchema);

const counterSchema = new Schema({
  _id: { type: String, required: true },
  value: { type: Number, required: true },
});
export const Counter = model('Counter', counterSchema);
