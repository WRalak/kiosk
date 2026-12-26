import type { ApplicationStatus } from '@kiosk/shared-types';
import type { Deps } from '../app';
import type { Tx } from '../db';
import { ApiError } from '../http/errors';
import { Upload } from '../models/delivery';
import { Business, Rider, Staff, type BusinessDoc, type RiderDoc } from '../models/marketplace';
import { Application, ApplicationEvent, type ApplicationDoc } from '../models/registration';

/** What is written about a registration, and what is left of it when someone goes. It decides nothing. */

export type By = { kind: 'applicant' } | { kind: 'staff'; id: string; email: string } | { kind: 'system' };

interface Step {
  note?: string | undefined;
  detail?: string | undefined;
  set?: Partial<Record<keyof ApplicationDoc, unknown>>;
  unset?: (keyof ApplicationDoc)[];
}
/** The only code that changes the status of something that was sent. It moves on from exactly where it was read, and writes down who moved it. */
export async function move(
  a: Pick<ApplicationDoc, 'id' | 'status'>,
  to: ApplicationStatus,
  by: By,
  { note, detail, set, unset }: Step,
  session: Tx,
): Promise<ApplicationDoc> {
  const next = await Application.findOneAndUpdate(
    { id: a.id, status: a.status },
    {
      $set: { status: to, ...set },
      ...(unset?.length && { $unset: Object.fromEntries(unset.map((k) => [k, 1])) }),
    },
    { session },
  );
  if (!next)
    throw new ApiError(409, 'MOVED_ON', 'Somebody just changed this registration. Look at it again.');
  await ApplicationEvent.create(
    {
      applicationId: a.id,
      from: a.status,
      to,
      byKind: by.kind,
      ...(by.kind === 'staff' && { by: by.email }),
      ...(note && { note }),
      ...(detail && { detail }),
    },
    { session },
  );
  return next;
}

/** Deletes files that a newer one replaced, unless something still uses them. */
export async function dropFiles(deps: Pick<Deps, 'storage'>, accountId: string, keys: string[]) {
  if (!keys.length) return;
  const [mine, rider, shops] = await Promise.all([
    Application.find({ accountId }),
    Rider.findOne({ accountId }),
    Business.find({
      id: { $in: (await Staff.find({ accountId, staffRole: 'owner' })).map((s) => s.businessId) },
    }),
  ]);
  const used = [...mine, ...(rider ? [rider] : []), ...shops].flatMap((x) =>
    x.documents.map((d) => d.fileKey),
  );
  for (const key of keys.filter((k) => !used.includes(k))) {
    await deps.storage.remove(key);
    await Upload.deleteOne({ key, accountId });
  }
}

/** When someone deletes their account. What they typed goes with the rest of it, when the 30 days are up. */
export async function closeRegistrations(accountId: string, session: Tx): Promise<void> {
  for (const a of await Application.find({ accountId }).session(session)) {
    if (!(await ApplicationEvent.exists({ applicationId: a.id }, { session })))
      await Application.deleteOne({ id: a.id }, { session });
    // One that staff suspended or closed stays so, and its ID number stays known, until everything is removed.
    else if (!['suspended', 'deactivated'].includes(a.status))
      await move(
        a,
        'deactivated',
        { kind: 'applicant' },
        { detail: 'Deleted their account', unset: ['idSealed', 'idHash'] },
        session,
      );
  }
}
/** What is left of it afterwards is that it existed, and what was decided. */
export const forgetRegistrations = (accountId: string) =>
  Application.updateMany(
    { accountId },
    { $set: { form: {}, documents: [], asked: [] }, $unset: { idSealed: 1, idHash: 1, note: 1 } },
  );
const DAY_MS = 86_400_000;
const DRAFTS_DAYS = 90;
/** Forms nobody came back to, with their files. */
export async function dropOldDrafts(deps: Pick<Deps, 'storage'>, now = new Date()): Promise<number> {
  const old = await Application.find({
    status: 'draft',
    submittedAt: { $exists: false },
    updatedAt: { $lt: new Date(now.getTime() - DRAFTS_DAYS * DAY_MS) },
  }).limit(100);
  let dropped = 0;
  for (const a of old) {
    if (await ApplicationEvent.exists({ applicationId: a.id })) continue;
    if (!(await Application.deleteOne({ id: a.id, status: 'draft', updatedAt: a.updatedAt })).deletedCount)
      continue;
    await dropFiles(
      deps,
      a.accountId,
      a.documents.map((d) => d.fileKey),
    );
    dropped++;
  }
  return dropped;
}

/**
 * An approved registration with what is true today. The shop changes its own phone and hours, and staff can change a
 * till, so the form it once sent isn't the last word. New details are compared with this.
 */
export async function asItStands(a: ApplicationDoc, session?: Tx): Promise<ApplicationDoc> {
  if (a.kind !== 'registration' || a.status !== 'approved') return a;
  const one = <T>(q: { session(s: Tx): T } & PromiseLike<unknown>) => (session ? q.session(session) : q);
  if (a.role === 'business') {
    const b = (await one(Business.findById(a.businessId ?? ''))) as BusinessDoc | null;
    if (!b) return a;
    return {
      ...a,
      form: {
        ...a.form,
        name: b.name,
        category: b.category,
        subcategories: b.subcategories,
        estate: b.estate,
        landmark: b.landmark,
        ...(b.location && { pin: { lng: b.location.coordinates[0]!, lat: b.location.coordinates[1]! } }),
        ...(b.phone && { phone: b.phone }),
        opensAt: b.opensAt,
        closesAt: b.closesAt,
        deliveryModes: b.deliveryModes,
        till: b.till,
        tillKind: b.tillKind,
        kraPin: b.kraPin,
      },
    };
  }
  const r = (await one(Rider.findById(a.riderId ?? ''))) as RiderDoc | null;
  if (!r) return a;
  return {
    ...a,
    form: {
      ...a.form,
      vehicle: r.vehicle,
      estate: r.estate,
      areas: r.areas,
      ...(r.plate && { plate: r.plate }),
      ...(r.payPhone && { payPhone: r.payPhone }),
      ...(r.emergency && { emergencyName: r.emergency.name, emergencyPhone: r.emergency.phone }),
    },
  };
}
