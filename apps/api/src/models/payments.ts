import { model, Schema } from 'mongoose';
import { ksh } from './types';

const ref = (name: string, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });

const paymentSchema = new Schema(
  {
    /** Missing when money arrived that matches no order; staff match it in the admin console. */
    orderId: ref('Order', false),
    /** Set when a rider is handing in cash by M-Pesa. */
    riderId: ref('Rider', false),
    provider: { type: String, enum: ['mpesa'], required: true, default: 'mpesa' },
    phone: { type: String },
    amount: ksh(),
    checkoutRequestId: { type: String, required: true, unique: true },
    merchantRequestId: { type: String },
    mpesaReceipt: { type: String },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'failed', 'expired'],
      required: true,
      default: 'pending',
    },
    resultCode: { type: String },
    rawCallback: { type: Schema.Types.Mixed },
    verifiedAt: { type: Date },
    lastCheckedAt: { type: Date },
    /** Staff sent it back to whoever paid it. */
    returned: { type: Boolean },
    /** No money moves. Development, staging and store reviewers only. */
    simulated: { type: Boolean, required: true, default: false },
    simulatedOutcome: { type: String, enum: ['paid', 'wrong_pin'] },
  },
  { timestamps: true },
);
paymentSchema.index(
  { mpesaReceipt: 1 },
  { unique: true, partialFilterExpression: { mpesaReceipt: { $exists: true } } },
);
// One prompt at a time per order.
paymentSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending', orderId: { $exists: true } },
    name: 'one_pending',
  },
);
paymentSchema.index({ orderId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: 1 });
export const Payment = model('Payment', paymentSchema);
export type PaymentDoc = InstanceType<typeof Payment>;

const refundSchema = new Schema(
  {
    orderId: { ...ref('Order'), index: true },
    amount: ksh(),
    reason: { type: String, required: true },
    status: {
      type: String,
      enum: ['requested', 'approved', 'declined', 'paid'],
      required: true,
      default: 'requested',
    },
    /** Complaints are about delivered orders. The others return money for goods that were never delivered. */
    kind: {
      type: String,
      enum: ['complaint', 'cancelled', 'overpayment'],
      required: true,
      default: 'complaint',
    },
    borneBy: { type: String, enum: ['business', 'kiosk'] },
    /** What the business said about it. */
    businessView: { type: String, enum: ['agrees', 'disagrees'] },
    businessPart: ksh({ default: 0 }),
    commissionBack: ksh({ default: 0 }),
    decidedBy: ref('AdminUser', false),
    note: { type: String },
  },
  { timestamps: true },
);
export const Refund = model('Refund', refundSchema);

const ticketSchema = new Schema(
  {
    accountId: { ...ref('Account'), index: true },
    orderId: ref('Order', false),
    message: { type: String, required: true },
    kind: { type: String, enum: ['support', 'dispute'], required: true, default: 'support' },
    role: { type: String, enum: ['customer', 'business', 'rider'], required: true, default: 'customer' },
    status: { type: String, enum: ['open', 'resolved'], required: true, default: 'open' },
    outcome: { type: String },
    owner: { type: String },
    reply: { type: String },
    resolvedBy: { type: String },
  },
  { timestamps: true },
);
export const Ticket = model('Ticket', ticketSchema);
