import {
  APPLICATION_CHECKS,
  CLOSED_ORDER_STATUSES,
  EDITABLE_APPLICATION,
  WAITING_APPLICATION,
  type Applicant,
  type ApplicationKind,
  type ApplicationStatus,
} from '@kiosk/shared-types';
import {
  businessRegistration,
  neededDocuments,
  riderRegistration,
  type ApplicationAct,
  type ApplicationInput,
  type BusinessRegistration,
  type RegistrationForm,
  type RiderRegistration,
  type saveRegistrationBody,
} from '@kiosk/validation';
import { randomInt } from 'node:crypto';
import type { z } from 'zod';
import type { Deps } from '../app';
import { DatabaseError, isDuplicate, transaction, type Tx } from '../db';
import { ApiError, notFound } from '../http/errors';
import { Account, RoleGrant, type AccountDoc } from '../models/identity';
import { Business, Order, Rider, Staff, type BusinessDoc, type RiderDoc } from '../models/marketplace';
import { Application, ApplicationEvent, type ApplicationDoc, type SentFile } from '../models/registration';
import { checkCategories } from './categories';
import { configAt } from './config';
import { activeJob } from './jobs';
import { remember } from './notify';
import { consume } from './rate-limit';
import { followLicence } from './restricted';
import { asItStands, dropFiles, move, type By } from './registration-record';
import { attachFile } from './storage';
import { changed } from './tracking';
import { zoneNamed } from './zones';

const DAY_SECONDS = 86_400;
const SYSTEM: By = { kind: 'system' };

// ---- What is asked ----

export const schemaOf = (role: Applicant) => (role === 'business' ? businessRegistration : riderRegistration);

/** Everything that is still missing or wrong, by field, document or `idNumber`. */
export function gapsOf(
  a: Pick<ApplicationDoc, 'role' | 'form' | 'documents' | 'idSealed'>,
): Record<string, string> {
  const gaps: Record<string, string> = {};
  const checked = schemaOf(a.role).safeParse(a.form);
  for (const issue of checked.error?.issues ?? []) gaps[String(issue.path[0] ?? 'form')] ??= issue.message;
  if (!a.idSealed) gaps.idNumber = 'Enter the number on the ID';
  for (const type of neededDocuments(a.role, a.form))
    if (!a.documents.some((d) => d.type === type)) gaps[type] = 'Send this document';
  return gaps;
}

// ---- Its history ----

/** Without letters and digits that are easily confused when read out. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const newReference = (role: Applicant) =>
  `${role === 'business' ? 'KB' : 'KR'}-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;

// ---- Filling it in ----

export const registrationOf = (accountId: string, role: Applicant, kind: ApplicationKind = 'registration') =>
  Application.findOne({ accountId, role, kind });

async function mustBeOpen(role: Applicant) {
  const { businessApplications, riderApplications } = await configAt('features');
  if (!(role === 'business' ? businessApplications : riderApplications))
    throw new ApiError(409, 'APPLICATIONS_OFF', 'KIOSK isn’t taking new applications at the moment.');
}
const canEdit = (a: Pick<ApplicationDoc, 'status' | 'kind'>) =>
  (EDITABLE_APPLICATION as readonly string[]).includes(a.status) ||
  // A change that was dealt with makes room for the next one.
  (a.kind === 'change' && a.status === 'approved');
const inReview = () => new ApiError(409, 'ALREADY_PENDING', 'Your application is already in review.');
function refuseEdit(a: ApplicationDoc): never {
  if ((WAITING_APPLICATION as readonly string[]).includes(a.status)) throw inReview();
  if (a.status === 'approved') throw new ApiError(409, 'ALREADY_APPROVED', 'You already have this role.');
  throw new ApiError(409, 'CLOSED', 'KIOSK has closed this registration. Contact support.');
}
/** Whoever is approved, and only they, may ask for approved details to be changed. */
async function approvedOne(accountId: string, role: Applicant): Promise<ApplicationDoc> {
  const base = await registrationOf(accountId, role);
  if (base?.status !== 'approved')
    throw new ApiError(409, 'NOT_APPROVED', 'Only an approved account can change its details.');
  return asItStands(base);
}

/** Keeps what has been typed and sent so far. Nobody at KIOSK is told until it is submitted. */
export async function saveDraft(
  deps: Deps,
  accountId: string,
  role: Applicant,
  kind: ApplicationKind,
  { step, form: typed, idNumber, documents }: z.output<typeof saveRegistrationBody>,
): Promise<void> {
  await mustBeOpen(role);
  const base = kind === 'change' ? await approvedOne(accountId, role) : null;
  const old = await registrationOf(accountId, role, kind);
  if (old && !canEdit(old)) refuseEdit(old);
  const had = old?.status === 'approved' ? [] : (old?.documents ?? []);
  for (const f of documents)
    if (!had.some((d) => d.fileKey === f.key)) await attachFile(deps.storage, f.key, 'document', accountId);
  const files: SentFile[] = [
    ...had.filter((d) => !documents.some((f) => f.type === d.type)),
    ...documents.map((f) => ({
      type: f.type,
      fileKey: f.key,
      at: had.find((d) => d.fileKey === f.key)?.at ?? new Date(),
    })),
  ];
  const asked = Object.keys(schemaOf(role).shape);
  const form = {
    ...Object.fromEntries(Object.entries(typed).filter(([key]) => asked.includes(key))),
    // What a shop sells decides its commission and whether it needs a licence, so that goes through support.
    ...(base && role === 'business' && pickKind(base.form)),
  };
  const values = {
    step,
    form,
    documents: files,
    ...(base && { businessId: base.businessId, riderId: base.riderId }),
    ...(idNumber && {
      idSealed: deps.vault.encrypt(idNumber, 'national-id'),
      idHash: deps.vault.hash('national-id', idNumber),
    }),
  };
  if (!old)
    await Application.create({ ...values, accountId, role, kind, reference: newReference(role) }).catch(
      (err: unknown) => {
        // The same page saved twice at once: the other one is there.
        if (!isDuplicate(err)) throw err;
      },
    );
  else {
    const again = old.status === 'approved';
    const saved = await Application.updateOne(
      { id: old.id, status: old.status },
      {
        $set: { ...values, ...(again && { status: 'draft' }) },
        ...(again && { $unset: { note: 1, submittedAt: 1, ...(!idNumber && { idSealed: 1, idHash: 1 }) } }),
      },
    );
    if (!saved.matchedCount) throw inReview();
    await dropFiles(
      deps,
      accountId,
      old.documents.filter((d) => !files.some((f) => f.fileKey === d.fileKey)).map((d) => d.fileKey),
    );
  }
}
const pickKind = (form: RegistrationForm) => ({
  ...(form.category && { category: form.category }),
  ...(form.subcategories && { subcategories: form.subcategories }),
  // The shop changes these itself, on its own pages.
  ...(form.opensAt && { opensAt: form.opensAt }),
  ...(form.closesAt && { closesAt: form.closesAt }),
  ...(form.deliveryModes && { deliveryModes: form.deliveryModes }),
});

/** Whether new details are being written or checked now. One that was approved or dropped is over. */
export const isOpenChange = (a: ApplicationDoc | null): a is ApplicationDoc =>
  a !== null && a.status !== 'approved' && Object.keys(a.form).length > 0;

/** Drops new details that were never sent, so the approved ones are all there is. */
export async function dropChange(deps: Deps, accountId: string, role: Applicant): Promise<void> {
  const change = await registrationOf(accountId, role, 'change');
  if (!isOpenChange(change) || !canEdit(change)) throw notFound('There’s nothing to drop.');
  // One that was sent before keeps its history. One that wasn't has none.
  if (await ApplicationEvent.exists({ applicationId: change.id }))
    await transaction((session) =>
      move(
        change,
        'draft',
        { kind: 'applicant' },
        {
          detail: 'Dropped by the applicant',
          set: { form: {}, documents: [], asked: [], step: 0 },
          unset: ['note', 'idSealed', 'idHash', 'submittedAt'],
        },
        session,
      ),
    );
  else await Application.deleteOne({ id: change.id });
  await dropFiles(
    deps,
    accountId,
    change.documents.map((d) => d.fileKey),
  );
}

// ---- Sending it ----

const CANT_ACCEPT =
  'We can’t accept this registration here. Contact KIOSK support, and we’ll look into it with you.';

/** Another person's registration that holds the same ID number and is in use. It stops this one, and support explains. */
async function refuseTaken(a: ApplicationDoc, session?: Tx) {
  if (
    a.idHash &&
    (await Application.exists(
      {
        role: a.role,
        kind: 'registration',
        idHash: a.idHash,
        accountId: { $ne: a.accountId },
        status: { $nin: ['draft', 'rejected'] },
      },
      session ? { session } : {},
    ))
  )
    throw new ApiError(409, 'ALREADY_REGISTERED', CANT_ACCEPT);
}
const onceEach = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    throw err instanceof DatabaseError && err.constraint === 'applications_one_id'
      ? new ApiError(409, 'ALREADY_REGISTERED', CANT_ACCEPT)
      : inReview();
  }
};

/** What a change really changes. Two ways to write the same thing aren't a change. */
export function differences(base: ApplicationDoc, change: ApplicationDoc): string[] {
  const tidy = (a: ApplicationDoc) => {
    const parsed = schemaOf(a.role).safeParse(a.form);
    return (parsed.success ? parsed.data : a.form) as Record<string, unknown>;
  };
  const [was, now] = [tidy(base), tidy(change)];
  const text = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...(v as string[])].sort() : (v ?? ''));
  return [
    ...Object.keys(now).filter((k) => text(was[k]) !== text(now[k])),
    ...(change.idHash && change.idHash !== base.idHash ? ['idNumber'] : []),
    ...change.documents.map((d) => d.type),
  ];
}
/** The new details on top of the approved ones: what will be true if staff say yes. */
export const merged = (base: ApplicationDoc, change: ApplicationDoc): ApplicationDoc => ({
  ...change,
  documents: [
    ...change.documents,
    ...base.documents.filter((d) => !change.documents.some((c) => c.type === d.type)),
  ],
  ...(!change.idSealed && base.idSealed && { idSealed: base.idSealed, idHash: base.idHash }),
});

/** Sends it to KIOSK. It has to be complete. Nothing opens: the role stays shut until staff approve it. */
export async function submit(
  deps: Deps,
  account: AccountDoc,
  role: Applicant,
  kind: ApplicationKind,
  review: boolean,
): Promise<void> {
  await consume(`register:${account.id}`, 10, DAY_SECONDS);
  await mustBeOpen(role);
  const a = await registrationOf(account.id, role, kind);
  if (!a || (kind === 'change' && a.status === 'approved')) throw notFound('There’s nothing to send yet.');
  if (!canEdit(a)) refuseEdit(a);
  const base = kind === 'change' ? await approvedOne(account.id, role) : null;
  const whole = base ? merged(base, a) : a;
  const gaps = gapsOf(whole);
  if (Object.keys(gaps).length)
    throw new ApiError(400, 'INCOMPLETE', 'Some details are still missing.', {
      fields: Object.fromEntries(Object.entries(gaps).map(([k, v]) => [k, [v]])),
    });
  // Kept as the server reads it, such as a phone number in full, so that two of them can be compared.
  const form = schemaOf(role).parse(whole.form) as RegistrationForm;
  await checkPlaces(whole);
  await refuseTaken(whole);
  if (base && !differences(base, a).length)
    throw new ApiError(400, 'NO_CHANGE', 'These are the details KIOSK already has.');
  await onceEach(() =>
    transaction(async (session) => {
      if (!base) await fileHolder(a, form, review, session);
      await send(a, session, form);
    }),
  );
  await tell(deps, account.id, role, base ? 'change_sent' : 'sent', a.reference);
}

async function checkPlaces({ role, form }: ApplicationDoc) {
  await zoneNamed(form.estate!);
  if (role === 'business') await checkCategories(form.category!, form.subcategories ?? []);
  for (const area of form.areas ?? []) await zoneNamed(area);
}

/** Sent, then checked by itself, then waiting for a person. All three are in its history. */
async function send(a: ApplicationDoc, session: Tx, form?: RegistrationForm) {
  const sent = await move(
    a,
    'submitted',
    { kind: 'applicant' },
    {
      set: { submittedAt: new Date(), asked: [], ...(form && { form }) },
      unset: ['note', 'reviewerId', 'reviewStartedAt'],
    },
    session,
  );
  await move(
    sent,
    'pending_review',
    SYSTEM,
    { detail: 'Checked for missing details, files and doubles' },
    session,
  );
}

/** Makes the business or rider the registration is about, shut, with a role that waits. */
async function fileHolder(a: ApplicationDoc, form: RegistrationForm, review: boolean, session: Tx) {
  const { accountId, role } = a;
  const grant = await RoleGrant.findOne({ accountId, role }).session(session).forUpdate();
  if (grant?.status === 'approved')
    throw new ApiError(409, 'ALREADY_APPROVED', 'You already have this role.');
  const target =
    role === 'business'
      ? {
          businessId: await saveBusiness(
            form,
            a.documents,
            review,
            a.businessId ?? grant?.businessId,
            session,
          ),
        }
      : { riderId: await saveRider(accountId, form, a.documents, session) };
  await RoleGrant.updateOne(
    { accountId, role },
    {
      $set: { status: 'pending', ...target, ...(role === 'business' && { staffRole: 'owner' }) },
      $unset: { note: 1, decidedBy: 1, decidedAt: 1 },
    },
    { upsert: true, session },
  );
  await Application.updateOne({ id: a.id }, { $set: target }, { session });
}

type Files = BusinessDoc['documents'];
/** As the business or rider keeps them. A file that was checked before stays checked. */
const papers = (files: SentFile[], had: Files = [], verified = false): Files =>
  files.map(
    (f) =>
      had.find((d) => d.fileKey === f.fileKey && (d.verified || !verified)) ?? {
        type: f.type,
        fileKey: f.fileKey,
        verified,
      },
  );

function businessValues(form: RegistrationForm) {
  const parsed = businessRegistration.safeParse(form);
  const f = (parsed.success ? parsed.data : form) as BusinessRegistration;
  return {
    name: f.name,
    estate: f.estate,
    landmark: f.landmark,
    ...(f.pin && { location: { type: 'Point' as const, coordinates: [f.pin.lng, f.pin.lat] } }),
    till: f.till,
    tillKind: f.tillKind ?? 'till',
    kraPin: f.kraPin,
    phone: f.phone,
  };
}
async function saveBusiness(
  form: RegistrationForm,
  files: SentFile[],
  review: boolean,
  previousId: string | null | undefined,
  session: Tx,
): Promise<string> {
  const values = {
    ...businessValues(form),
    category: form.category!,
    subcategories: form.subcategories ?? [],
    opensAt: form.opensAt!,
    closesAt: form.closesAt!,
    deliveryModes: [...new Set(form.deliveryModes)],
    status: 'pending' as const,
    open: false,
    review,
    // Applying again without new files keeps the ones already sent.
    ...(files.length && { documents: papers(files) }),
  };
  if (previousId) {
    await Business.updateOne({ id: previousId }, { $set: values }, { session });
    return previousId;
  }
  const [business] = await Business.create([values], { session });
  return business!.id;
}

function riderValues(form: RegistrationForm) {
  const parsed = riderRegistration.safeParse(form);
  const f = (parsed.success ? parsed.data : form) as Partial<RiderRegistration>;
  return {
    $set: {
      vehicle: f.vehicle!,
      estate: f.estate!,
      areas: f.areas ?? [],
      ...(f.plate && { plate: f.plate }),
      ...(f.emergencyPhone && { emergency: { name: f.emergencyName!, phone: f.emergencyPhone } }),
      ...(f.payPhone && { payPhone: f.payPhone }),
    },
    ...(!f.plate && { $unset: { plate: 1 } }),
  };
}
async function saveRider(
  accountId: string,
  form: RegistrationForm,
  files: SentFile[],
  session: Tx,
): Promise<string> {
  const { $set, ...rest } = riderValues(form);
  const rider = await Rider.findOneAndUpdate(
    { accountId },
    { $set: { ...$set, ...(files.length && { documents: papers(files) }) }, ...rest },
    { upsert: true, session },
  );
  return rider!.id;
}

/**
 * From apps made before the longer form. It is filed the same way, but what the old form never asked is missing, so
 * staff have to ask for it before they can approve.
 */
export async function apply(
  deps: Deps,
  account: AccountDoc,
  { documents, role, ...input }: ApplicationInput,
  review: boolean,
): Promise<void> {
  await mustBeOpen(role);
  await zoneNamed(input.estate);
  if ('category' in input) await checkCategories(input.category, input.subcategories);
  const old = await registrationOf(account.id, role);
  if (old && !canEdit(old)) refuseEdit(old);
  for (const f of documents) await attachFile(deps.storage, f.key, 'document', account.id);
  const { location, ...rest } = { location: undefined, ...input };
  const form = { ...old?.form, ...rest, ...(location && { pin: location }) } as RegistrationForm;
  const files = [
    ...documents.map((f) => ({ type: f.type, fileKey: f.key, at: new Date() })),
    ...(old?.documents ?? []).filter((d) => !documents.some((f) => f.type === d.type)),
  ];
  await onceEach(() =>
    transaction(async (session) => {
      const a = old
        ? await Application.findOneAndUpdate(
            { id: old.id, status: old.status },
            { $set: { form, documents: files } },
            { session },
          )
        : (
            await Application.create(
              [{ accountId: account.id, role, form, documents: files, reference: newReference(role) }],
              { session },
            )
          )[0];
      if (!a) throw inReview();
      await fileHolder(a, form, review, session);
      await send(a, session);
    }),
  );
  await tell(
    deps,
    account.id,
    role,
    'sent',
    old?.reference ?? (await registrationOf(account.id, role))!.reference,
  );
}

/** Keeps what staff noted about a business's or a rider's documents. */
export const saveDocuments = (holder: BusinessDoc | RiderDoc, session: Tx) =>
  ('vehicle' in holder ? Rider : (Business as unknown as typeof Rider)).updateOne(
    { id: holder.id },
    { $set: { documents: holder.documents } },
    { session },
  );

// ---- Deciding ----

interface Staffer {
  /** May change where a business is paid. */
  tills: boolean;
  id: string;
  email: string;
  phone?: string | undefined;
}
type KeepRecord = (
  what: { action: string; target: string; app: ApplicationDoc; to: ApplicationStatus },
  session: Tx,
) => Promise<void>;
const DID: Record<ApplicationAct['do'], string> = {
  start: 'Started reviewing',
  ask: 'Asked for more about',
  approve: 'Approved',
  reject: 'Rejected',
  suspend: 'Suspended',
  reactivate: 'Reactivated',
  deactivate: 'Deactivated',
};
const NOW: Record<ApplicationAct['do'], ApplicationStatus> = {
  start: 'under_verification',
  ask: 'info_required',
  approve: 'approved',
  reject: 'rejected',
  suspend: 'suspended',
  reactivate: 'approved',
  deactivate: 'deactivated',
};
const FROM: Record<ApplicationAct['do'], readonly ApplicationStatus[]> = {
  start: ['submitted', 'pending_review'],
  ask: ['pending_review', 'under_verification'],
  approve: ['under_verification'],
  reject: ['pending_review', 'under_verification', 'info_required'],
  suspend: ['approved'],
  reactivate: ['suspended', 'deactivated'],
  deactivate: ['approved', 'suspended'],
};

/**
 * Everything staff can do to a registration. `record` writes the audit entry in the same transaction, so nothing can
 * be decided without a trace of who did it.
 */
export async function decide(
  deps: Deps,
  applicationId: string,
  act: ApplicationAct,
  staff: Staffer,
  record: KeepRecord,
): Promise<ApplicationStatus> {
  const by: By = { kind: 'staff', id: staff.id, email: staff.email };
  const found = await Application.findById(applicationId);
  if (!found || found.status === 'draft') throw notFound('Application not found.');
  const person = await Account.findById(found.accountId).orFail();
  if (staff.phone && staff.phone === person.phone)
    throw new ApiError(403, 'YOUR_OWN', 'This is your own registration. Someone else has to decide it.');
  const to = NOW[act.do];
  const done = await onceEach(() =>
    transaction(async (session) => {
      const a = await Application.findById(applicationId).session(session).forUpdate().orFail();
      if (!FROM[act.do].includes(a.status))
        throw act.do === 'approve' && a.status === 'pending_review'
          ? new ApiError(409, 'NOT_REVIEWED', 'Start the review and check the details before you approve it.')
          : new ApiError(409, 'ALREADY_DECIDED', 'This registration has moved on. Look at it again.');
      if (['suspend', 'reactivate', 'deactivate'].includes(act.do) && a.kind === 'change')
        throw new ApiError(409, 'WRONG_KIND', 'Do this on the registration itself.');
      const note = 'note' in act ? act.note : undefined;
      if (act.do === 'start')
        await move(a, to, by, { set: { reviewerId: staff.id, reviewStartedAt: new Date() } }, session);
      else if (act.do === 'ask') {
        await move(
          a,
          to,
          by,
          { note, set: { asked: act.asked, note }, detail: act.asked.join(', ') },
          session,
        );
        if (a.kind === 'registration')
          await RoleGrant.updateOne(
            { accountId: a.accountId, role: a.role },
            { $set: { note } },
            { session },
          );
      } else if (act.do === 'approve') {
        const needed = Object.keys(APPLICATION_CHECKS[a.role]);
        if (needed.some((c) => !act.checked.includes(c)))
          throw new ApiError(409, 'NOT_CHECKED', 'Tick each check once you have done it.');
        if (a.kind === 'change' && a.role === 'business' && !staff.tills) {
          const base = await asItStands(
            await registrationOf(a.accountId, 'business').session(session).orFail(),
            session,
          );
          if (differences(base, a).some((k) => k === 'till' || k === 'tillKind'))
            throw new ApiError(
              403,
              'NEEDS_TILLS',
              'It changes where the business is paid. Someone who may change tills has to approve it.',
            );
        }
        await approve(a, by, `Checked: ${needed.join(', ')}`, session);
      } else if (act.do === 'reject') {
        const decided = { decidedBy: staff.id, decidedAt: new Date() };
        await move(a, to, by, { note, set: { ...decided, note, asked: [] } }, session);
        if (a.kind === 'registration')
          await RoleGrant.updateOne(
            { accountId: a.accountId, role: a.role },
            { $set: { status: 'rejected', note, ...decided } },
            { session },
          );
      } else await setStanding(a, to as Standing, by, note!, session);
      const name = a.role === 'business' ? (a.form.name ?? 'a business') : person.name || 'a rider';
      const which = a.kind === 'change' ? `${a.role} details` : `${a.role} application`;
      await record(
        { action: `${DID[act.do]} ${which}`, target: `${name} (${a.reference})`, app: a, to },
        session,
      );
      return a;
    }),
  );
  await tell(
    deps,
    done.accountId,
    done.role,
    done.kind === 'change' && act.do in CHANGE ? `change_${act.do as keyof typeof CHANGE}` : act.do,
    done.reference,
    'note' in act ? act.note : undefined,
  );
  return to;
}

/** Test builds may approve without files or a review. Staff never can, and production has no way to call it. */
export async function approveInTest(
  deps: Deps,
  accountId: string,
  role: Applicant,
  record: (target: string, session: Tx) => Promise<void>,
): Promise<void> {
  const a = await registrationOf(accountId, role);
  if (!a || a.status === 'draft') throw notFound('Application not found.');
  await transaction(async (session) => {
    if (!(WAITING_APPLICATION as readonly string[]).includes(a.status))
      throw new ApiError(409, 'ALREADY_DECIDED', 'This application has already been decided.');
    await approve(a, SYSTEM, 'Approved in a test build, without any check', session, false);
    await record(`${role} ${a.reference}`, session);
  });
  await tell(deps, accountId, role, 'approve', a.reference);
}

/** The only code that approves a business or rider role. */
async function approve(a: ApplicationDoc, by: By, detail: string, session: Tx, strict = true) {
  const base =
    a.kind === 'change'
      ? await Application.findOne({ accountId: a.accountId, role: a.role, kind: 'registration' })
          .session(session)
          .forUpdate()
          .orFail()
      : null;
  if (base && base.status !== 'approved')
    throw new ApiError(
      409,
      'NOT_APPROVED',
      'The account itself isn’t approved, so its details can’t be changed.',
    );
  const whole = base ? merged(base, a) : a;
  const gaps = Object.keys(gapsOf(whole));
  if (strict && gaps.length)
    throw new ApiError(409, 'DOCUMENTS_MISSING', `Still missing: ${gaps.join(', ')}. Ask for it first.`);
  const decided = { decidedAt: new Date(), ...(by.kind === 'staff' && { decidedBy: by.id }) };
  await refuseTaken(whole, session);
  if (base) {
    // The approved record becomes the new one. What it said before is in the audit log.
    await Application.updateOne(
      { id: base.id },
      {
        $set: {
          form: whole.form,
          documents: whole.documents,
          idSealed: whole.idSealed,
          idHash: whole.idHash,
        },
      },
      { session },
    );
    if (a.role === 'business') {
      const shop = await Business.findById(base.businessId ?? '')
        .session(session)
        .orFail();
      await Business.updateOne(
        { id: shop.id },
        { $set: { ...businessValues(whole.form), documents: papers(whole.documents, shop.documents, true) } },
        { session },
      );
    } else {
      const rider = await Rider.findById(base.riderId ?? '')
        .session(session)
        .orFail();
      const { $set, ...rest } = riderValues(whole.form);
      await Rider.updateOne(
        { id: rider.id },
        { $set: { ...$set, documents: papers(whole.documents, rider.documents, true) }, ...rest },
        { session },
      );
    }
  } else {
    const grant = await RoleGrant.findOneAndUpdate(
      { accountId: a.accountId, role: a.role, status: 'pending' },
      { $set: { status: 'approved', ...decided }, $unset: { note: 1 } },
      { session },
    );
    if (!grant) throw new ApiError(409, 'ALREADY_DECIDED', 'This application has already been decided.');
    if (a.role === 'business') {
      const shop = await Business.findById(grant.businessId ?? '')
        .session(session)
        .orFail();
      await Business.updateOne(
        { id: shop.id },
        { $set: { status: 'active', documents: shop.documents.map((d) => ({ ...d, verified: true })) } },
        { session },
      );
      await Staff.updateOne(
        { businessId: shop.id, accountId: a.accountId },
        { $set: { staffRole: 'owner', active: true } },
        { upsert: true, session },
      );
    } else {
      const rider = await Rider.findById(grant.riderId ?? '')
        .session(session)
        .orFail();
      await Rider.updateOne(
        { id: rider.id },
        { $set: { documents: rider.documents.map((d) => ({ ...d, verified: true })) } },
        { session },
      );
    }
  }
  await move(a, 'approved', by, { detail, set: { ...decided, asked: [] }, unset: ['note'] }, session);
}

// ---- After approval ----

type Standing = 'approved' | 'suspended' | 'deactivated';
/** The registration and everything it opened, together: suspended, closed for good, or back again. */
async function setStanding(a: ApplicationDoc, to: Standing, by: By, note: string, session: Tx) {
  if (a.role === 'business') {
    const shop = await Business.findById(a.businessId ?? '')
      .session(session)
      .orFail();
    if (to === 'deactivated') await closeBusiness(shop, note, session);
    else {
      if (a.status === 'deactivated') await reopenStaff(shop.id, session);
      await setTrading(shop, to === 'approved' ? 'active' : 'suspended', by, session);
    }
  } else {
    const rider = await Rider.findById(a.riderId ?? '')
      .session(session)
      .orFail();
    if (to === 'deactivated') {
      if (await activeJob(rider.id).session(session))
        throw new ApiError(
          409,
          'JOB_OPEN',
          'They’re on a delivery. Wait for it to end, or take it off them.',
        );
      if (rider.cashInHand)
        throw new ApiError(409, 'CASH_HELD', 'They still hold cash from deliveries. Count it in first.');
      await RoleGrant.updateOne(
        { riderId: rider.id, role: 'rider' },
        { $set: { status: 'rejected', note } },
        { session },
      );
    } else if (a.status === 'deactivated')
      await RoleGrant.updateOne(
        { riderId: rider.id, role: 'rider' },
        { $set: { status: 'approved' }, $unset: { note: 1 } },
        { session },
      );
    await setRiding(rider.id, to !== 'approved', session);
  }
  await move(a, to, by, to === 'approved' ? { note, unset: ['note'] } : { note, set: { note } }, session);
}

const familyOf = async (shopId: string, session: Tx) => [
  shopId,
  ...(await Business.find({ parentId: shopId }).session(session)).map((b) => b.id),
];
/** Shuts a business and its branches, and the app for everybody who works there. */
async function closeBusiness(shop: BusinessDoc, note: string, session: Tx) {
  const ids = await familyOf(shop.id, session);
  if (await Order.exists({ businessId: { $in: ids }, status: { $nin: CLOSED_ORDER_STATUSES } }, { session }))
    throw new ApiError(
      409,
      'ORDERS_OPEN',
      'It has orders in progress. Suspend it, and close it once they’re done.',
    );
  await Business.updateMany(
    { id: { $in: ids } },
    { $set: { status: 'suspended', open: false, licenceStop: false } },
    { session },
  );
  await RoleGrant.updateMany(
    { role: 'business', businessId: { $in: ids }, status: 'approved' },
    { $set: { status: 'rejected', note } },
    { session },
  );
}
async function reopenStaff(shopId: string, session: Tx) {
  const ids = await familyOf(shopId, session);
  const people = await Staff.find({ businessId: { $in: ids }, active: true }).session(session);
  await RoleGrant.updateMany(
    {
      role: 'business',
      businessId: { $in: ids },
      status: 'rejected',
      accountId: { $in: people.map((p) => p.accountId) },
    },
    { $set: { status: 'approved' }, $unset: { note: 1 } },
    { session },
  );
}

async function setTrading(business: BusinessDoc, to: 'active' | 'suspended', by: By, session: Tx) {
  if (to === 'active' && business.licenceStop)
    throw new ApiError(
      409,
      'NO_LICENCE',
      'This shop is paused because its licence isn’t in date. It opens again when a new one is approved.',
    );
  // A branch waits here for its first yes. A new business waits on the Applications page, with its papers.
  const from =
    to === 'suspended'
      ? 'active'
      : business.parentId && business.status === 'pending'
        ? 'pending'
        : 'suspended';
  const done = await Business.updateOne(
    // Paused for its licence as well as for something else: a new licence alone won't bring it back.
    {
      id: business.id,
      ...(from === 'active' ? { $or: [{ status: from }, { licenceStop: true }] } : { status: from }),
    },
    { $set: { status: to, licenceStop: false, ...(to === 'suspended' && { open: false }) } },
    { session },
  );
  if (!done.matchedCount) throw new ApiError(409, 'NO_CHANGE', `This business isn’t ${from}.`);
  if (to === 'active') await followLicence(business.id, by.kind === 'staff' ? by.email : 'system', session);
  return from;
}
async function setRiding(riderId: string, suspended: boolean, session: Tx) {
  await Rider.updateOne({ id: riderId }, { $set: { suspended } }, { session });
  // Someone mid-delivery finishes it; they just can't take another.
  if (suspended)
    await Rider.updateOne(
      { id: riderId, status: 'online' },
      { $set: { status: 'offline' }, $unset: { lastLocation: 1, lastSeenAt: 1 } },
      { session },
    );
}

/** From a business's or rider's own page. A registration that goes with it says the same afterwards. */
export async function setAccount(
  who: { business: BusinessDoc } | { rider: RiderDoc },
  to: 'approved' | 'suspended',
  by: By,
  note: string,
  session: Tx,
): Promise<void> {
  const a = await Application.findOne({
    kind: 'registration',
    ...('business' in who ? { businessId: who.business.id } : { riderId: who.rider.id }),
  })
    .session(session)
    .forUpdate();
  if (a?.status === 'deactivated')
    throw new ApiError(409, 'CLOSED', 'This account was deactivated. Reactivate it on its application page.');
  if (a && a.status !== to && ['approved', 'suspended'].includes(a.status))
    return setStanding(a, to, by, note, session);
  if ('business' in who)
    await setTrading(who.business, to === 'approved' ? 'active' : 'suspended', by, session);
  else await setRiding(who.rider.id, to !== 'approved', session);
}

// ---- Telling them ----

const CHANGE = { approve: 1, reject: 1, ask: 1, start: 1, sent: 1 };
type Told = 'sent' | ApplicationAct['do'] | `change_${keyof typeof CHANGE}`;
/** Kept in the app, and sent as a notification, or an SMS where they have no notifications. */
async function tell(
  deps: Deps,
  accountId: string,
  role: Applicant,
  what: Told,
  reference: string,
  note = '',
) {
  const app = role === 'business' ? 'KIOSK Business' : 'KIOSK Rider';
  const messages: Record<Told, [title: string, body: string]> = {
    sent: [
      'We have your registration',
      `Your ${role} registration ${reference} is in and waiting for approval. Follow it in the ${app} app.`,
    ],
    start: ['We’re checking your details', `KIOSK has started checking your registration ${reference}.`],
    ask: [
      'We need something more',
      `Your registration ${reference} needs something: ${note} Open the ${app} app to send it.`,
    ],
    approve: [
      'You’re approved',
      `Your ${role} registration ${reference} is approved. Open the ${app} app to start.`,
    ],
    reject: [
      'Your registration wasn’t approved',
      `Your registration ${reference} wasn’t approved. ${note} Open the ${app} app to fix it and apply again.`,
    ],
    suspend: [
      'Your account is on hold',
      role === 'business' ? `Your shop is paused on KIOSK: ${note}` : `You can’t take new jobs: ${note}`,
    ],
    reactivate: [
      'You’re back',
      role === 'business'
        ? 'Your shop can trade on KIOSK again. Open the app to go live.'
        : 'Your rider account is active. Go online to get jobs.',
    ],
    deactivate: [
      'Your account is closed',
      `KIOSK has closed your ${role} account ${reference}: ${note} Contact support if you think this is wrong.`,
    ],
    change_sent: [
      'We have your new details',
      `The new details for ${reference} are waiting for a check. The approved ones stay in use until then.`,
    ],
    change_start: [
      'We’re checking your new details',
      `KIOSK has started checking the new details for ${reference}. The approved ones stay in use until then.`,
    ],
    change_ask: [
      'Your new details need something',
      `The new details for ${reference} need something: ${note} Open the ${app} app to send it.`,
    ],
    change_approve: [
      'Your new details are approved',
      `KIOSK has approved the new details for ${reference}. They’re in use now. Not you? Contact KIOSK support now.`,
    ],
    change_reject: [
      'Your new details weren’t approved',
      `The new details for ${reference} weren’t approved. ${note} The approved ones stay in use.`,
    ],
  };
  const [title, body] = messages[what];
  changed(deps, 'application');
  const path = `/${role}/${what.startsWith('change_') ? 'details' : 'status'}`;
  await remember(deps, accountId, role, { title, body, path });
}
