import { CATEGORY_KEYS, CURRENCY_CODES, here, PAYMENT_PROVIDERS } from '@kiosk/shared-types';
import { AD_PLACEMENTS, CONFIG_KEYS, PLANS } from '@kiosk/validation';
import { model, Schema } from 'mongoose';
import { countryField, perCountry } from '../country';
import { ksh } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

/** Applies to records that must never change once written. */
function appendOnly(schema: Schema, what: string): void {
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

/** One version of one group of settings. The newest that has started is in force. */
const configVersionSchema = new Schema(
  {
    ...countryField,
    key: { type: String, enum: CONFIG_KEYS, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    effectiveFrom: { type: Date, required: true },
    note: { type: String },
    by: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'configVersions' },
);
configVersionSchema.index({ country: 1, key: 1, effectiveFrom: -1, _id: -1 });
appendOnly(configVersionSchema, 'Settings history');
perCountry(configVersionSchema);
export const ConfigVersion = model('ConfigVersion', configVersionSchema);

/** A commission rate for everyone, one category or one business. Rates are added, never edited. */
const commissionRuleSchema = new Schema(
  {
    ...countryField,
    category: { type: String, enum: CATEGORY_KEYS },
    businessId: ref('Business', false),
    pct: { type: Number, required: true, min: 0, max: 100 },
    kind: { type: String, enum: ['standard', 'promotional'], required: true, default: 'standard' },
    effectiveFrom: { type: Date, required: true },
    /** Only promotional rates end; then the standard one applies again. */
    effectiveTo: { type: Date },
    note: { type: String },
    by: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'commissionRules' },
);
commissionRuleSchema.index({ effectiveFrom: -1, _id: -1 });
appendOnly(commissionRuleSchema, 'Commission history');
perCountry(commissionRuleSchema);
export const CommissionRule = model('CommissionRule', commissionRuleSchema);

export const LEDGER_ACCOUNTS = {
  mpesa: 'asset',
  airtel: 'asset',
  mtn: 'asset',
  paystack: 'asset',
  bank: 'asset',
  rider_cash: 'asset',
  customer_deposits: 'liability',
  unmatched_receipts: 'liability',
  business_payable: 'liability',
  rider_payable: 'liability',
  payouts_in_transit: 'liability',
  refunds_payable: 'liability',
  customer_credit: 'liability',
  ads_prepaid: 'liability',
  order_clearing: 'liability',
  owner_funds: 'equity',
  commission_revenue: 'revenue',
  delivery_revenue: 'revenue',
  service_fee_revenue: 'revenue',
  ad_revenue: 'revenue',
  subscription_revenue: 'revenue',
  rider_cost: 'expense',
  promotion_cost: 'expense',
  delivery_subsidy_cost: 'expense',
  referral_cost: 'expense',
  loyalty_cost: 'expense',
  refund_loss: 'expense',
  payment_cost: 'expense',
  operating_expense: 'expense',
} as const;
/** Where payouts leave from. */
export const PAID_FROM = ['mpesa', 'airtel', 'mtn', 'paystack', 'bank'] as const;
export type LedgerAccount = keyof typeof LEDGER_ACCOUNTS;
const ACCOUNTS = Object.keys(LEDGER_ACCOUNTS) as LedgerAccount[];

export const LEDGER_TYPES = [
  'customer_payment',
  'sale',
  'commission',
  'delivery_fee',
  'service_fee',
  'promotion',
  'credit_used',
  'rider_earning',
  'delivery_subsidy',
  'refund',
  'payout',
  'cash_handed_in',
  'referral_reward',
  'loyalty_reward',
  'ad_payment',
  'subscription_payment',
  'processing_fee',
  'operating_expense',
  'transfer',
  'correction',
] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

/**
 * Double-entry book. Each row moves one amount from a credit account to a debit account, so debits and
 * credits are equal by construction. Mistakes are fixed with a reversing row.
 */
const ledgerSchema = new Schema(
  {
    ...countryField,
    /** Built from what happened (for example `sale:<order>`), so nothing can be posted twice. */
    key: { type: String, required: true, unique: true },
    type: { type: String, enum: LEDGER_TYPES, required: true },
    debit: { type: String, enum: ACCOUNTS, required: true },
    credit: { type: String, enum: ACCOUNTS, required: true },
    amount: ksh({ min: 1 }),
    currency: { type: String, enum: CURRENCY_CODES, required: true, default: () => here().currency.code },
    status: { type: String, enum: ['posted'], required: true, default: 'posted' },
    at: { type: Date, required: true },
    /** A staff email, or `system:<process>`. */
    actor: { type: String, required: true },
    reference: { type: String, required: true },
    orderId: ref('Order', false),
    businessId: ref('Business', false),
    riderId: ref('Rider', false),
    accountId: ref('Account', false),
    reverses: ref('LedgerEntry', false),
    /** Test money: kept out of every report and payout. */
    simulated: { type: Boolean, required: true, default: false },
    meta: { type: Schema.Types.Mixed },
  },
  { collection: 'ledgerEntries', versionKey: false },
);
ledgerSchema.index({ at: -1 });
ledgerSchema.index({ businessId: 1, at: -1 }, { sparse: true });
ledgerSchema.index({ riderId: 1, at: -1 }, { sparse: true });
ledgerSchema.index({ orderId: 1 }, { sparse: true });
ledgerSchema.index(
  { reverses: 1 },
  { unique: true, partialFilterExpression: { reverses: { $exists: true } } },
);
appendOnly(ledgerSchema, 'The ledger');
perCountry(ledgerSchema);
export const LedgerEntry = model('LedgerEntry', ledgerSchema);

const OPEN_PAYOUT = ['waiting', 'sending', 'unknown', 'failed'] as const;
const payoutSchema = new Schema(
  {
    ...countryField,
    payeeType: { type: String, enum: ['business', 'rider', 'customer'], required: true },
    payeeId: { type: Schema.Types.ObjectId, required: true },
    refundId: ref('Refund', false),
    /** Unmatched money going back to its sender. */
    paymentId: ref('Payment', false),
    periodFrom: { type: Date },
    periodTo: { type: Date, required: true },
    gross: ksh(),
    /** Cash a rider still holds is kept back from their pay. */
    deductions: ksh({ default: 0 }),
    net: ksh({ min: 1 }),
    channel: { type: String, enum: ['b2c', 'till', 'paybill'], required: true },
    /** Whose account the money leaves. Only M-Pesa is sent by KIOSK itself; a person sends the rest and records it. */
    provider: { type: String, enum: [...PAYMENT_PROVIDERS, 'bank'], required: true, default: 'mpesa' },
    currency: { type: String, enum: CURRENCY_CODES, required: true, default: () => here().currency.code },
    destination: { type: String, required: true },
    status: {
      type: String,
      enum: [...OPEN_PAYOUT, 'paid', 'cancelled'],
      required: true,
      default: 'waiting',
    },
    preparedBy: { type: String, required: true },
    approvedBy: { type: String },
    /** Sent to Safaricom with each try, so the same try can never pay twice. */
    requestId: { type: String },
    conversationId: { type: String },
    mpesaRef: { type: String },
    failure: { type: String },
    attempts: { type: Number, required: true, default: 0 },
    sentAt: { type: Date },
    paidAt: { type: Date },
    simulated: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
// At most one payout on its way to each payee.
payoutSchema.index(
  { payeeId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: [...OPEN_PAYOUT] }, payeeType: { $in: ['business', 'rider'] } },
    name: 'one_open',
  },
);
payoutSchema.index(
  { refundId: 1 },
  { unique: true, partialFilterExpression: { refundId: { $exists: true } } },
);
payoutSchema.index(
  { paymentId: 1 },
  { unique: true, partialFilterExpression: { paymentId: { $exists: true } } },
);
payoutSchema.index(
  { mpesaRef: 1 },
  { unique: true, partialFilterExpression: { mpesaRef: { $exists: true } } },
);
payoutSchema.index({ requestId: 1 }, { sparse: true });
payoutSchema.index({ status: 1, createdAt: -1 });
payoutSchema.index({ payeeType: 1, payeeId: 1, createdAt: -1 });
perCountry(payoutSchema);
export const Payout = model('Payout', payoutSchema);
export type PayoutDoc = InstanceType<typeof Payout>;

const referralSchema = new Schema(
  {
    ...countryField,
    referrerId: { ...ref('Account'), index: true },
    friendId: { ...ref('Account'), unique: true },
    /** Keyed hash: one referral per phone, even if the account is deleted and made again. */
    phoneHash: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['waiting', 'rewarded', 'held', 'refused'],
      required: true,
      default: 'waiting',
    },
    reason: { type: String },
    orderId: ref('Order', false),
    rewardedAt: { type: Date },
  },
  { timestamps: true },
);
perCountry(referralSchema);
export const Referral = model('Referral', referralSchema);

/** KIOSK credit: spent on orders, never paid out as cash. */
const creditMoveSchema = new Schema(
  {
    ...countryField,
    key: { type: String, required: true, unique: true },
    accountId: { ...ref('Account'), index: true },
    change: { type: Number, required: true, validate: Number.isSafeInteger },
    kind: { type: String, enum: ['referral', 'loyalty', 'order', 'returned', 'goodwill'], required: true },
    orderId: ref('Order', false),
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'creditMoves' },
);
appendOnly(creditMoveSchema, 'Credit history');
perCountry(creditMoveSchema);
export const CreditMove = model('CreditMove', creditMoveSchema);

/** Points are kept in lots, so the oldest are used first and each lot expires on its own date. */
const pointLotSchema = new Schema(
  {
    ...countryField,
    accountId: ref('Account'),
    orderId: { ...ref('Order'), unique: true },
    earned: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    remaining: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'pointLots' },
);
pointLotSchema.index({ accountId: 1, expiresAt: 1 });
perCountry(pointLotSchema);
export const PointLot = model('PointLot', pointLotSchema);

const pointMoveSchema = new Schema(
  {
    ...countryField,
    accountId: { ...ref('Account'), index: true },
    change: { type: Number, required: true, validate: Number.isSafeInteger },
    kind: { type: String, enum: ['earned', 'redeemed', 'expired', 'refunded'], required: true },
    orderId: ref('Order', false),
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'pointMoves' },
);
appendOnly(pointMoveSchema, 'Points history');
perCountry(pointMoveSchema);
export const PointMove = model('PointMove', pointMoveSchema);

const campaignSchema = new Schema(
  {
    ...countryField,
    businessId: { ...ref('Business'), index: true },
    productId: ref('Product', false),
    placement: { type: String, enum: AD_PLACEMENTS, required: true },
    title: { type: String, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    /** Paid up front from the business's KIOSK balance. */
    budget: ksh({ min: 1 }),
    status: {
      type: String,
      enum: ['review', 'approved', 'refused', 'stopped'],
      required: true,
      default: 'review',
    },
    note: { type: String },
    impressions: { type: Number, required: true, default: 0 },
    clicks: { type: Number, required: true, default: 0 },
    /** Its money has been booked as earned. */
    settled: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
campaignSchema.index({ status: 1, placement: 1, startsAt: 1, endsAt: 1 });
perCountry(campaignSchema);
export const Campaign = model('Campaign', campaignSchema);

/** One view or click per person per hour, so refreshing a screen can't inflate the numbers. */
const adEventSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    at: { type: Date, required: true, expires: 7 * 86_400 },
  },
  { collection: 'adEvents' },
);
export const AdEvent = model('AdEvent', adEventSchema);

const subscriptionSchema = new Schema(
  {
    ...countryField,
    businessId: { ...ref('Business'), unique: true },
    plan: { type: String, enum: PLANS, required: true, default: 'free' },
    price: ksh({ default: 0 }),
    renewsAt: { type: Date },
    status: { type: String, enum: ['active', 'cancelling'], required: true, default: 'active' },
  },
  { timestamps: true },
);
perCountry(subscriptionSchema);
export const Subscription = model('Subscription', subscriptionSchema);
