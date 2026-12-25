import type { BusinessDoc, RiderDoc } from '../models/marketplace';
import { REQUIRED_DOCUMENTS } from '@kiosk/shared-types';
import type { ApplicationInput } from '@kiosk/validation';
import { isDuplicate, transaction, type Tx } from '../db';
import type { Deps } from '../app';
import { ApiError, notFound } from '../http/errors';
import { Account, RoleGrant } from '../models/identity';
import { Business, Rider, Staff } from '../models/marketplace';
import { checkCategories } from './categories';
import { configAt } from './config';
import { zoneNamed } from './zones';
import { attachFile, type Storage } from './storage';

type Files = { type: string; fileKey: string; verified: boolean }[];
type Details<R> = Omit<Extract<ApplicationInput, { role: R }>, 'documents'>;

export async function apply(
  accountId: string,
  { documents: files, ...input }: ApplicationInput,
  review: boolean,
  storage: Storage,
): Promise<void> {
  const { businessApplications, riderApplications } = await configAt('features');
  if (!(input.role === 'business' ? businessApplications : riderApplications))
    throw new ApiError(409, 'APPLICATIONS_OFF', 'KIOSK isn’t taking new applications at the moment.');
  await zoneNamed(input.estate);
  if (input.role === 'business') await checkCategories(input.category, input.subcategories);
  for (const f of files) await attachFile(storage, f.key, 'document', accountId);
  const documents = files.map((f) => ({ type: f.type, fileKey: f.key, verified: false }));
  try {
    await transaction(async (session) => {
      const existing = await RoleGrant.findOne({ accountId, role: input.role }).session(session);
      if (existing?.status === 'pending')
        throw new ApiError(409, 'ALREADY_PENDING', 'Your application is already in review.');
      if (existing?.status === 'approved')
        throw new ApiError(409, 'ALREADY_APPROVED', 'You already have this role.');

      const target =
        input.role === 'business'
          ? {
              businessId: await saveBusiness(input, documents, review, existing?.businessId, session),
              staffRole: 'owner',
            }
          : { riderId: await saveRider(accountId, input, documents, session) };
      await RoleGrant.updateOne(
        { accountId, role: input.role },
        { $set: { status: 'pending', ...target }, $unset: { note: 1, decidedBy: 1, decidedAt: 1 } },
        { upsert: true, session },
      );
    });
  } catch (err) {
    if (isDuplicate(err))
      throw new ApiError(409, 'ALREADY_PENDING', 'Your application is already in review.');
    throw err;
  }
}

async function saveBusiness(
  input: Details<'business'>,
  documents: Files,
  review: boolean,
  previousId: string | null | undefined,
  session: Tx,
): Promise<string> {
  const { role: _role, location, ...details } = input;
  const values = {
    ...details,
    deliveryModes: [...new Set(details.deliveryModes)],
    ...(location && { location: { type: 'Point' as const, coordinates: [location.lng, location.lat] } }),
    status: 'pending' as const,
    open: false,
    review,
    // Applying again without new files keeps the ones already sent.
    ...(documents.length && { documents }),
  };
  if (previousId) {
    await Business.updateOne({ id: previousId }, { $set: values }, { session });
    return previousId;
  }
  const [business] = await Business.create([values], { session });
  return business!.id;
}

async function saveRider(
  accountId: string,
  input: Details<'rider'>,
  documents: Files,
  session: Tx,
): Promise<string> {
  const rider = await Rider.findOneAndUpdate(
    { accountId },
    {
      $set: {
        vehicle: input.vehicle,
        estate: input.estate,
        ...(input.plate && { plate: input.plate }),
        ...(documents.length && { documents }),
      },
      ...(!input.plate && { $unset: { plate: 1 } }),
    },
    { upsert: true, session },
  );
  return rider!.id;
}

/** Keeps what staff noted about a business's or a rider's documents. */
export const saveDocuments = (holder: BusinessDoc | RiderDoc, session: Tx) =>
  ('vehicle' in holder ? Rider : (Business as unknown as typeof Rider)).updateOne(
    { id: holder.id },
    { $set: { documents: holder.documents } },
    { session },
  );

/** Staff have looked at the files by the time they approve, so they are marked checked. */
async function checkDocuments(
  grant: { role: string; businessId?: string | undefined; riderId?: string | undefined },
  session: Tx,
) {
  const holder =
    grant.role === 'business'
      ? await Business.findById(grant.businessId ?? '')
          .session(session)
          .orFail()
      : await Rider.findById(grant.riderId ?? '')
          .session(session)
          .orFail();
  const needed: readonly string[] =
    'vehicle' in holder
      ? REQUIRED_DOCUMENTS[holder.vehicle === 'bicycle' ? 'bicycle' : 'rider']
      : REQUIRED_DOCUMENTS.business;
  if (needed.some((type) => !holder.documents.some((d) => d.type === type)))
    throw new ApiError(409, 'DOCUMENTS_MISSING', 'Some documents haven’t been sent. Reject and say which.');
  for (const d of holder.documents) d.verified = true;
  await saveDocuments(holder, session);
}

type Decision = { decision: 'approve' } | { decision: 'reject'; note: string };

/**
 * The only code that approves a business or rider role. `record` runs in the same transaction, so a
 * decision can't be saved without its audit entry.
 */
export async function decide(
  deps: Deps,
  grantId: string,
  decision: Decision,
  decidedBy: string | undefined,
  record: (target: string, session: Tx) => Promise<void>,
): Promise<'approved' | 'rejected'> {
  const status = decision.decision === 'approve' ? 'approved' : 'rejected';
  const { accountId, label, app } = await transaction(async (session) => {
    const grant = await RoleGrant.findOneAndUpdate(
      { id: grantId, status: 'pending', role: { $in: ['business', 'rider'] } },
      {
        $set: {
          status,
          decidedAt: new Date(),
          ...(decidedBy && { decidedBy }),
          ...(decision.decision === 'reject' && { note: decision.note }),
        },
      },
      { session },
    );
    if (!grant) {
      if (await RoleGrant.exists({ id: grantId }, { session }))
        throw new ApiError(409, 'ALREADY_DECIDED', 'This application has already been decided.');
      throw notFound('Application not found.');
    }
    // Test builds may approve without files. Staff never can.
    if (status === 'approved' && decidedBy) await checkDocuments(grant, session);
    let name = 'rider role';
    if (grant.role === 'business') {
      const business = await Business.findOneAndUpdate(
        { id: grant.businessId },
        { $set: { status: status === 'approved' ? 'active' : 'pending' } },
        { session },
      ).orFail();
      name = business.name;
      if (status === 'approved')
        await Staff.updateOne(
          { businessId: business.id, accountId: grant.accountId },
          { $set: { staffRole: 'owner', active: true } },
          { upsert: true, session },
        );
    }
    await record(`${name} (${grant.role} application ${grant.id})`, session);
    return {
      accountId: grant.accountId,
      label: name,
      app: grant.role === 'business' ? 'KIOSK Business' : 'KIOSK Rider',
    };
  });

  // The decision stands even if the SMS fails; the app shows it too.
  const account = await Account.findById(accountId);
  const message =
    decision.decision === 'approve'
      ? `KIOSK: your application for ${label} is approved. Open the ${app} app to start.`
      : `KIOSK: your application for ${label} wasn’t approved. ${decision.note} Open the ${app} app to fix it and apply again.`;
  if (account && !account.deletion)
    await deps.sms
      .send(account.phone, message)
      .catch((err: unknown) => deps.report('sms', err, { message: 'Decision SMS failed' }));
  return status;
}
