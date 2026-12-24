import { ADMIN_ROLES } from '@kiosk/shared-types';
import { model, Schema, type InferSchemaType, type Types } from 'mongoose';

const adminUserSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    name: { type: String, required: true },
    role: { type: String, enum: ADMIN_ROLES, required: true },
    passwordHash: { type: String, required: true, select: false },
    /** AES-256-GCM, never plain text. */
    totpSecret: { type: String, required: true, select: false },
    /** The last authenticator time step used, so a code can't be used twice. */
    lastTotpStep: { type: Number, required: true, default: 0 },
    failedAttempts: { type: Number, required: true, default: 0 },
    lockedUntil: { type: Date },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'adminUsers' },
);
export const AdminUser = model('AdminUser', adminUserSchema);
export type AdminUserDoc = InferSchemaType<typeof adminUserSchema> & { _id: Types.ObjectId };

const adminSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    adminUserId: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true, index: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true, collection: 'adminSessions' },
);
export const AdminSession = model('AdminSession', adminSessionSchema);

const auditLogSchema = new Schema(
  {
    actor: { type: String, required: true },
    actorRole: { type: String },
    action: { type: String, required: true },
    target: { type: String, required: true },
    ip: { type: String },
    outcome: { type: String, enum: ['ok', 'denied', 'failed'], required: true },
    at: { type: Date, required: true, default: () => new Date() },
  },
  { collection: 'auditLogs', versionKey: false },
);
auditLogSchema.index({ at: -1 });
const refuse = () => {
  throw new Error('The audit log is append-only');
};
auditLogSchema.pre(
  ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete'],
  refuse,
);
auditLogSchema.pre(['deleteOne', 'deleteMany'], refuse);
auditLogSchema.pre('save', function () {
  if (!this.isNew) refuse();
});
export const AuditLog = model('AuditLog', auditLogSchema);
