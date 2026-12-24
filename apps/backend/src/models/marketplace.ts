import {
  BUSINESS_STATUSES,
  CATEGORY_KEYS,
  COUNTER_METHODS,
  DELIVERY_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RIDER_STATUSES,
  STAFF_ROLES,
  VEHICLES,
} from '@kiosk/shared-types';
import { model, Schema } from 'mongoose';
import { countryField, perCountry } from '../country';
import { document, ksh, point } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

const businessSchema = new Schema(
  {
    ...countryField,
    name: { type: String, required: true },
    category: { type: String, enum: CATEGORY_KEYS, required: true },
    estate: { type: String, required: true },
    landmark: { type: String, required: true },
    location: { type: point },
    opensAt: { type: String, required: true },
    closesAt: { type: String, required: true },
    open: { type: Boolean, required: true, default: false },
    minOrder: ksh({ default: 0 }),
    deliveryModes: { type: [{ type: String, enum: DELIVERY_MODES }], required: true },
    till: { type: String, required: true },
    tillKind: { type: String, enum: ['till', 'paybill'], required: true, default: 'till' },
    /** Shown to customers who have an order here. Never the owner's sign-in number unless they choose it. */
    phone: { type: String },
    kraPin: { type: String, required: true },
    status: { type: String, enum: BUSINESS_STATUSES, required: true, default: 'pending' },
    /** A photo URL, or `art:<name>` for an illustration that ships with the app. */
    cover: { type: String },
    rating: { type: Number, min: 0, max: 5 },
    ratingCount: { type: Number, required: true, default: 0 },
    /** Owned by a store-review login: hidden from everyone else. */
    review: { type: Boolean, required: true, default: false },
    documents: [document],
    /** The shop this one is a branch of. Each branch has its own stock, staff, till and approval. */
    parentId: ref('Business', false),
    /** Staff have paused payouts, for example during a dispute. */
    payoutHold: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
businessSchema.index({ location: '2dsphere' });
businessSchema.index({ status: 1, category: 1, estate: 1 });
businessSchema.index({ parentId: 1 }, { sparse: true });
perCountry(businessSchema);
export const Business = model('Business', businessSchema);
export type BusinessDoc = InstanceType<typeof Business>;

const staffSchema = new Schema(
  {
    ...countryField,
    businessId: ref('Business'),
    accountId: ref('Account'),
    staffRole: { type: String, enum: STAFF_ROLES, required: true },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'staff' },
);
staffSchema.index({ businessId: 1, accountId: 1 }, { unique: true });
perCountry(staffSchema);
export const Staff = model('Staff', staffSchema);

const riderSchema = new Schema(
  {
    ...countryField,
    accountId: { ...ref('Account'), unique: true },
    vehicle: { type: String, enum: VEHICLES, required: true },
    plate: { type: String },
    estate: { type: String, required: true },
    status: { type: String, enum: RIDER_STATUSES, required: true, default: 'offline' },
    lastLocation: { type: point },
    lastSeenAt: { type: Date },
    rating: { type: Number, min: 0, max: 5 },
    onTimePct: { type: Number, min: 0, max: 100 },
    cashInHand: ksh({ default: 0 }),
    suspended: { type: Boolean, required: true, default: false },
    drops: { type: Number, required: true, default: 0 },
    lateDrops: { type: Number, required: true, default: 0 },
    documents: [document],
    /** Who KIOSK tells if the rider asks for help. */
    emergency: { type: new Schema({ name: String, phone: String }, { _id: false }) },
    payoutHold: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
riderSchema.index({ lastLocation: '2dsphere' });
perCountry(riderSchema);
export const Rider = model('Rider', riderSchema);

const priced = new Schema({ label: { type: String, required: true }, price: ksh() }, { _id: false });

const productSchema = new Schema(
  {
    ...countryField,
    businessId: ref('Business'),
    name: { type: String, required: true },
    description: { type: String, default: '' },
    section: { type: String, required: true },
    price: ksh(),
    wasPrice: ksh({ required: false }),
    variants: [priced],
    addons: [priced],
    stock: { type: Number, required: true, min: 0, default: 0 },
    lowStockAt: { type: Number, required: true, min: 0, default: 0 },
    available: { type: Boolean, required: true, default: true },
    /** Hidden by KIOSK staff; the business can't show it again. */
    blocked: { type: Boolean, required: true, default: false },
    /** How many people have reported it since staff last looked. */
    reports: { type: Number, required: true, default: 0 },
    images: [String],
    flags: {
      prescription: { type: Boolean, default: false },
      ageRestricted: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);
productSchema.index({ businessId: 1, section: 1, name: 1 });
perCountry(productSchema);
export const Product = model('Product', productSchema);
export type ProductDoc = InstanceType<typeof Product>;

const productReportSchema = new Schema(
  {
    ...countryField,
    productId: ref('Product'),
    accountId: ref('Account'),
    reason: { type: String, required: true },
  },
  { timestamps: true, collection: 'productReports' },
);
productReportSchema.index({ productId: 1, accountId: 1 }, { unique: true });
perCountry(productReportSchema);
export const ProductReport = model('ProductReport', productReportSchema);

const orderSchema = new Schema(
  {
    ...countryField,
    number: { type: String, required: true, unique: true },
    customerId: ref('Account'),
    businessId: ref('Business'),
    items: [
      new Schema(
        {
          productId: ref('Product'),
          name: { type: String, required: true },
          variant: { type: String },
          addons: [priced],
          note: { type: String },
          qty: { type: Number, required: true, min: 1 },
          unitPrice: ksh(),
        },
        { _id: false },
      ),
    ],
    subtotal: ksh(),
    deliveryFee: ksh(),
    /** The part of the delivery fee that is surge pricing. */
    surge: ksh({ default: 0 }),
    distanceKm: { type: Number, min: 0 },
    /** What KIOSK expected to make on the delivery when it accepted the order. Missing when no KIOSK rider can. */
    economics: {
      type: new Schema(
        {
          fee: ksh(),
          riderPay: ksh(),
          processing: ksh(),
          operating: ksh(),
          margin: { type: Number, required: true, validate: Number.isSafeInteger },
          shortfall: ksh(),
          minimumMargin: ksh(),
        },
        { _id: false },
      ),
    },
    /** Set only when the promotional budget covers part of the delivery. */
    subsidy: {
      type: new Schema(
        {
          reserved: ksh(),
          /** What it needed once the trip ended; the rest goes back to the budget. */
          used: { type: Number, min: 0 },
          /** Which day's or month's budget it came from. */
          budget: { type: String, required: true },
        },
        { _id: false },
      ),
    },
    serviceFee: ksh({ default: 0 }),
    /** KIOSK credit used, already taken off `total`. */
    credit: ksh({ default: 0 }),
    /** What the customer saves: the sum of `promotions`. */
    discount: ksh(),
    promotions: [
      new Schema(
        {
          promotionId: ref('Promotion'),
          amount: ksh(),
          funder: { type: String, enum: ['business', 'kiosk'], required: true },
        },
        { _id: false },
      ),
    ],
    code: { type: String },
    /** Fixed when the order is placed, so a later rate change can't alter it. */
    commissionPct: { type: Number, required: true, default: 0 },
    commission: ksh({ default: 0 }),
    commissionRuleId: ref('CommissionRule', false),
    /** Placed by a store reviewer: kept out of the books. */
    review: { type: Boolean, required: true, default: false },
    /** Reasons staff may want to look at this order. */
    flags: [String],
    total: ksh(),
    slot: { type: String, enum: ['now', 'scheduled'], required: true, default: 'now' },
    scheduledFor: { type: Date },
    address: {
      type: new Schema(
        {
          label: String,
          estate: String,
          city: String,
          region: String,
          street: String,
          landmark: String,
          building: String,
          house: String,
          directions: String,
          phone: String,
          location: point,
        },
        { _id: false },
      ),
    },
    instructions: { type: String },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true, default: 'unpaid' },
    paymentStartedAt: { type: Date },
    status: { type: String, enum: ORDER_STATUSES, required: true, default: 'pending' },
    history: [
      new Schema(
        {
          status: { type: String, enum: ORDER_STATUSES, required: true },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
    ],
    deliveryMode: { type: String, enum: DELIVERY_MODES },
    riderId: ref('Rider', false),
    /** Never selected by default; never leaves the API. */
    deliveryPinHash: { type: String, select: false },
    proofPhotoKey: { type: String },
    failReason: { type: String },
    /** Why the business rejected or cancelled it. */
    closeReason: { type: String },
    rating: { type: Number, min: 1, max: 5 },
    ratedAt: { type: Date },
    deliveredAt: { type: Date },
    clientKey: { type: String },
    refundRequests: { type: Number, required: true, default: 0 },
    /** The steps the customer, and `arrived` for the shop, have already heard about, so nobody is told twice. */
    told: { type: [String], default: [] },
  },
  { timestamps: true },
);
orderSchema.index({ businessId: 1, createdAt: -1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index(
  { customerId: 1, clientKey: 1 },
  { unique: true, partialFilterExpression: { clientKey: { $exists: true } } },
);
orderSchema.index({ status: 1, paymentStatus: 1, createdAt: 1 });
orderSchema.index({ status: 1, updatedAt: 1 });
orderSchema.index({ riderId: 1, createdAt: -1 });
orderSchema.index({ deliveredAt: -1 }, { sparse: true });
perCountry(orderSchema);
export const Order = model('Order', orderSchema);
export type OrderDoc = InstanceType<typeof Order>;

/** A sale made at the counter, outside KIOSK. The shop's own record: none of this money is KIOSK's. */
const counterSaleSchema = new Schema(
  {
    ...countryField,
    businessId: ref('Business'),
    by: ref('Account'),
    clientKey: { type: String, required: true },
    items: [
      new Schema(
        {
          productId: { type: Schema.Types.ObjectId, ref: 'Product' },
          name: { type: String, required: true },
          qty: { type: Number, required: true, min: 1 },
          total: ksh(),
        },
        { _id: false },
      ),
    ],
    total: ksh(),
    method: { type: String, enum: COUNTER_METHODS, required: true },
    reference: { type: String },
    note: { type: String },
    /** Undone by mistake or by the customer. It stays in the list, crossed out. */
    voidedAt: { type: Date },
    voidedBy: ref('Account', false),
  },
  { timestamps: true, collection: 'counterSales' },
);
counterSaleSchema.index({ businessId: 1, createdAt: -1 });
counterSaleSchema.index({ businessId: 1, clientKey: 1 }, { unique: true });
/** One M-Pesa message can't be shown for two sales. */
counterSaleSchema.index(
  { businessId: 1, reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $exists: true } } },
);
perCountry(counterSaleSchema);
export const CounterSale = model('CounterSale', counterSaleSchema);

/** People choosing together from one shop. The host takes it all to their own basket, and it goes after a day. */
const groupSchema = new Schema(
  {
    ...countryField,
    code: { type: String, required: true, unique: true },
    hostId: ref('Account'),
    businessId: ref('Business'),
    status: { type: String, enum: ['open', 'closed'], required: true, default: 'open' },
    people: [
      new Schema(
        {
          accountId: ref('Account'),
          items: [
            new Schema(
              {
                productId: ref('Product'),
                variant: { type: String },
                addons: [String],
                note: { type: String },
                qty: { type: Number, required: true, min: 1 },
              },
              { _id: false },
            ),
          ],
        },
        { _id: false },
      ),
    ],
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true },
);
perCountry(groupSchema);
export const GroupBasket = model('GroupBasket', groupSchema);
