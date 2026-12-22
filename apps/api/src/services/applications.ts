import { defaultCommissionPct, type ApplicationInput } from '@kiosk/shared';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Account, RoleGrant } from '../models/identity';
import { Business, Rider, Staff } from '../models/marketplace';

export async function apply(
  accountId: Types.ObjectId,
  input: ApplicationInput,
  review: boolean,
): Promise<void> {
  try {
    await mongoose.connection.transaction(async (session) => {
      const existing = await RoleGrant.findOne({ accountId, role: input.role }).session(session);
      if (existing?.status === 'pending')
        throw new ApiError(409, 'ALREADY_PENDING', 'Your application is already in review.');
      if (existing?.status === 'approved')
        throw new ApiError(409, 'ALREADY_APPROVED', 'You already have this role.');

      const target =
        input.role === 'business'
          ? {
              businessId: await saveBusiness(input, review, existing?.businessId, session),
              staffRole: 'owner',
            }
          : { riderId: await saveRider(accountId, input, session) };
      await RoleGrant.updateOne(
        { accountId, role: input.role },
        { $set: { status: 'pending', ...target }, $unset: { note: 1, decidedBy: 1, decidedAt: 1 } },
        { upsert: true, session },
      );
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000)
      throw new ApiError(409, 'ALREADY_PENDING', 'Your application is already in review.');
    throw err;
  }
}

async function saveBusiness(
  input: Extract<ApplicationInput, { role: 'business' }>,
  review: boolean,
  previousId: Types.ObjectId | null | undefined,
  session: ClientSession,
): Promise<Types.ObjectId> {
  const { role: _role, location, ...details } = input;
  const values = {
    ...details,
    deliveryModes: [...new Set(details.deliveryModes)],
    ...(location && { location: { type: 'Point' as const, coordinates: [location.lng, location.lat] } }),
    commissionPct: defaultCommissionPct(input.category),
    status: 'pending' as const,
    open: false,
    review,
  };
  if (previousId) {
    await Business.updateOne({ _id: previousId }, { $set: values }, { session, runValidators: true });
    return previousId;
  }
  const [business] = await Business.create([values], { session });
  return business!._id;
}

async function saveRider(
  accountId: Types.ObjectId,
  input: Extract<ApplicationInput, { role: 'rider' }>,
  session: ClientSession,
): Promise<Types.ObjectId> {
  const rider = await Rider.findOneAndUpdate(
    { accountId },
    {
      $set: { vehicle: input.vehicle, estate: input.estate, ...(input.plate && { plate: input.plate }) },
      ...(!input.plate && { $unset: { plate: 1 } }),
    },
    { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true, runValidators: true },
  );
  return rider!._id;
}

type Decision = { decision: 'approve' } | { decision: 'reject'; note: string };

/**
 * The only code that approves a business or rider role. `record` runs in the same transaction, so a
 * decision can't be saved without its audit entry.
 */
export async function decide(
  deps: Deps,
  grantId: string | Types.ObjectId,
  decision: Decision,
  decidedBy: Types.ObjectId | undefined,
  record: (target: string, session: ClientSession) => Promise<void>,
): Promise<'approved' | 'rejected'> {
  const status = decision.decision === 'approve' ? 'approved' : 'rejected';
  const { accountId, label } = await mongoose.connection.transaction(async (session) => {
    const grant = await RoleGrant.findOneAndUpdate(
      { _id: grantId, status: 'pending', role: { $in: ['business', 'rider'] } },
      {
        $set: {
          status,
          decidedAt: new Date(),
          ...(decidedBy && { decidedBy }),
          ...(decision.decision === 'reject' && { note: decision.note }),
        },
      },
      { returnDocument: 'after', session },
    );
    if (!grant) {
      if (await RoleGrant.exists({ _id: grantId }).session(session))
        throw new ApiError(409, 'ALREADY_DECIDED', 'This application has already been decided.');
      throw notFound('Application not found.');
    }
    let name = 'rider role';
    if (grant.role === 'business') {
      const business = await Business.findOneAndUpdate(
        { _id: grant.businessId },
        { $set: { status: status === 'approved' ? 'active' : 'pending' } },
        { returnDocument: 'after', session },
      ).orFail();
      name = business.name;
      if (status === 'approved')
        await Staff.updateOne(
          { businessId: business._id, accountId: grant.accountId },
          { $set: { staffRole: 'owner', active: true } },
          { upsert: true, session },
        );
    }
    await record(`${name} (${grant.role} application ${grant._id})`, session);
    return { accountId: grant.accountId, label: name };
  });

  // The decision stands even if the SMS fails; the app shows it too.
  const account = await Account.findById(accountId);
  const message =
    decision.decision === 'approve'
      ? `KIOSK: your application for ${label} is approved. Open the app and switch role to start.`
      : `KIOSK: your application for ${label} wasn’t approved. ${decision.note} Open the app to fix it and apply again.`;
  if (account && !account.deletion)
    await deps.sms
      .send(account.phone, message)
      .catch((err: unknown) => deps.logger.error({ err }, 'Decision SMS failed'));
  return status;
}
