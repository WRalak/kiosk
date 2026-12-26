import {
  APPLICATION_STATUSES,
  hasMotor,
  WAITING_APPLICATION,
  type AdminSection,
  type Applicant,
  type ApplicationStatus,
  type DocumentType,
} from '@kiosk/shared-types';
import { distanceKm, formatPhone, maskCode, maskPhone } from '@kiosk/utilities';
import {
  normalisePhone,
  type AdminApplication,
  type ApplicationRow,
  type Registration,
  type RegistrationForm,
} from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { AdminUser } from '../models/admin';
import { Account, RoleGrant } from '../models/identity';
import { Business, Rider } from '../models/marketplace';
import { Application, ApplicationEvent, applications, type ApplicationDoc } from '../models/registration';
import { differences, gapsOf, isOpenChange, merged, registrationOf } from './applications';
import { categoryNames } from './categories';
import type { Vault } from './crypto';
import { asItStands } from './registration-record';
import { centres } from './zones';

// ---- For the applicant ----

const idEnds = (vault: Vault, a: ApplicationDoc) =>
  a.idSealed ? vault.decrypt(a.idSealed, 'national-id').slice(-3) : null;

async function toRegistration(vault: Vault, a: ApplicationDoc): Promise<Registration> {
  const events = await ApplicationEvent.find({ applicationId: a.id }).sort({ at: 1, id: 1 });
  return {
    reference: a.reference,
    role: a.role,
    kind: a.kind,
    status: a.status,
    step: a.step,
    form: a.form,
    idEnds: idEnds(vault, a),
    documents: a.documents.map((d) => d.type),
    asked: a.asked,
    note: a.note ?? null,
    submittedAt: a.submittedAt?.toISOString() ?? null,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    savedAt: a.updatedAt.toISOString(),
    // What it did, and what they were told. Who at KIOSK did it, and staff's own notes, stay with staff.
    events: events.map((e) => ({ at: e.at.toISOString(), status: e.to, note: e.note ?? null })),
  };
}
export async function registrationsOf(vault: Vault, accountId: string, role: Applicant) {
  const [first, change] = await Promise.all([
    registrationOf(accountId, role),
    registrationOf(accountId, role, 'change'),
  ]);
  return {
    registration: first && (await toRegistration(vault, await asItStands(first))),
    change: isOpenChange(change) ? await toRegistration(vault, change) : null,
  };
}

// ---- For staff ----

/** Told to staff: a draft nobody has sent is still the applicant's own. */
export const SENT = { submittedAt: { $exists: true }, status: { $ne: 'draft' as const } };
export const WAITING = { status: { $in: [...WAITING_APPLICATION] } };
/** The part of the console that each kind belongs to. */
export const SECTION_FOR = { business: 'approvals', rider: 'riders' } as const satisfies Record<
  Applicant,
  AdminSection
>;
const LABELS: Record<string, string> = {
  ownerName: 'Owner’s full name',
  mpesaPhone: 'M-Pesa phone number',
  email: 'Email',
  name: 'Business name',
  category: 'Type of business',
  subcategories: 'Also sells',
  phone: 'Phone for customers',
  altName: 'Alternative contact',
  altPhone: 'Alternative contact’s phone',
  estate: 'Estate',
  town: 'Town',
  county: 'County',
  landmark: 'Address',
  pin: 'Place on the map',
  opensAt: 'Opens',
  closesAt: 'Closes',
  deliveryModes: 'Delivery',
  tillKind: 'Paid to a',
  till: 'Till or Paybill number',
  kraPin: 'KRA PIN',
  permit: 'Has a business permit',
  noPermitWhy: 'Why there is no permit',
  legalName: 'Full legal name',
  home: 'Home address',
  areas: 'Wants to work in',
  vehicle: 'Travels by',
  plate: 'Number plate',
  model: 'Make and model',
  emergencyName: 'Emergency contact',
  emergencyPhone: 'Emergency contact’s phone',
  kinName: 'Next of kin',
  kinPhone: 'Next of kin’s phone',
  kinRelation: 'Next of kin is their',
  payName: 'Paid to, name',
  payPhone: 'Paid on, M-Pesa number',
  idNumber: 'National ID number',
  national_id: 'National ID',
  national_id_back: 'Back of the ID',
  profile_photo: 'Photo of the rider',
  business_permit: 'Business permit',
  shop_front: 'Photo of the shop',
  driving_licence: 'Driving licence',
  insurance: 'Motor insurance',
  logbook: 'Logbook',
};
export const labelOf = (key: string) => LABELS[key] ?? key;
const PHONES = ['mpesaPhone', 'phone', 'altPhone', 'emergencyPhone', 'kinPhone', 'payPhone'] as const;
/** Hidden until someone gives a reason to see them. */
const PRIVATE = ['email', 'home', ...PHONES] as const;
const words = (v: string) => v.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

type Names = Awaited<ReturnType<typeof categoryNames>>;
function show(key: string, form: RegistrationForm, names: Names, open: boolean): string {
  const v = form[key as keyof RegistrationForm];
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return 'Not given';
  if (key === 'pin') return `${form.pin!.lat.toFixed(5)}, ${form.pin!.lng.toFixed(5)}`;
  if (key === 'category' || key === 'subcategories')
    return [v]
      .flat()
      .map((k) => names(String(k)))
      .join(', ');
  if ((PHONES as readonly string[]).includes(key)) {
    const phone = normalisePhone(String(v)) ?? '';
    return open ? formatPhone(phone) : maskPhone(phone);
  }
  if (!open && (PRIVATE as readonly string[]).includes(key)) return 'Given';
  if (Array.isArray(v)) return v.map((x) => words(x).replace(/^Kiosk/, 'KIOSK')).join(', ');
  return ['tillKind', 'permit', 'vehicle'].includes(key) ? words(String(v)) : String(v);
}
const FIELDS = {
  business: [
    ['name', 'category', 'subcategories', 'ownerName', 'mpesaPhone', 'email', 'phone', 'altName', 'altPhone'],
    ['estate', 'town', 'county', 'landmark', 'pin', 'opensAt', 'closesAt', 'deliveryModes'],
    ['tillKind', 'till', 'kraPin', 'permit', 'noPermitWhy'],
  ].flat(),
  rider: [
    ['legalName', 'email', 'estate', 'home', 'areas', 'vehicle', 'plate', 'model'],
    ['payName', 'payPhone', 'emergencyName', 'emergencyPhone', 'kinName', 'kinPhone', 'kinRelation'],
  ].flat(),
};

const baseOf = (a: ApplicationDoc) =>
  a.kind === 'change'
    ? registrationOf(a.accountId, a.role).then((base) => base && asItStands(base))
    : Promise.resolve(null);
const titleOf = (a: ApplicationDoc, person: string) =>
  a.role === 'business' ? a.form.name || 'No name yet' : a.form.legalName || person || 'No name yet';

function rowOf(
  a: ApplicationDoc,
  person: { name: string; phone: string } | undefined,
  reviewer: string | null,
  names: Names,
  whole: ApplicationDoc,
): ApplicationRow {
  const { form } = a;
  return {
    id: a.id,
    reference: a.reference,
    role: a.role,
    kind: a.kind,
    status: a.status,
    title: titleOf(a, person?.name ?? ''),
    applicant: person?.name ?? '',
    phone: maskPhone(person?.phone),
    about: [
      a.role === 'business' ? form.category && names(form.category) : form.vehicle && words(form.vehicle),
      a.role === 'rider' && form.vehicle && hasMotor(form.vehicle) && form.plate,
      form.estate,
    ]
      .filter(Boolean)
      .join(' · '),
    submittedAt: a.submittedAt?.toISOString() ?? null,
    updatedAt: a.updatedAt.toISOString(),
    reviewer,
    missing: Object.keys(gapsOf(whole)).length,
  };
}

const people = async (list: ApplicationDoc[]) => {
  const [accounts, staff, names, bases] = await Promise.all([
    Account.find({ id: { $in: list.map((a) => a.accountId) } }),
    AdminUser.find({ id: { $in: list.flatMap((a) => [a.reviewerId ?? [], a.decidedBy ?? []].flat()) } }),
    categoryNames(),
    Application.find({
      kind: 'registration',
      accountId: { $in: list.filter((a) => a.kind === 'change').map((a) => a.accountId) },
    }),
  ]);
  return {
    names,
    person: (a: ApplicationDoc) => accounts.find((p) => p.id === a.accountId),
    email: (id: string | undefined) => staff.find((s) => s.id === id)?.email ?? null,
    whole: (a: ApplicationDoc) => {
      const base = bases.find((b) => b.accountId === a.accountId && b.role === a.role);
      return a.kind === 'change' && base ? merged(base, a) : a;
    },
  };
};
export async function applicationRows(list: ApplicationDoc[]): Promise<ApplicationRow[]> {
  const { names, person, email, whole } = await people(list);
  return list.map((a) => rowOf(a, person(a), email(a.reviewerId), names, whole(a)));
}
/** How many stand at each status. */
export async function applicationCounts(role: Applicant): Promise<Record<string, number>> {
  const found = await Application.totals<{ status: ApplicationStatus; n: number }>(
    { status: sql`${applications.status}`, n: sql`count(*)` },
    { ...SENT, role },
    sql`group by 1`,
  );
  return Object.fromEntries(
    APPLICATION_STATUSES.map((s) => [s, Number(found.find((f) => f.status === s)?.n ?? 0)]),
  );
}

/** How many wait for the staff who can open these parts of the console. */
export async function waitingFor(sections: readonly AdminSection[]) {
  const count = (role: Applicant) =>
    sections.includes(SECTION_FOR[role]) ? Application.count({ role, ...WAITING }) : 0;
  return { business: await count('business'), rider: await count('rider') };
}

export async function applicationDetail(vault: Vault, a: ApplicationDoc): Promise<AdminApplication> {
  const [{ names, person, email, whole }, base, events, grant, flags] = await Promise.all([
    people([a]),
    baseOf(a),
    ApplicationEvent.find({ applicationId: a.id }).sort({ at: -1, id: -1 }),
    RoleGrant.findOne({ accountId: a.accountId, role: a.role }),
    flagsOf(a),
  ]);
  const full = whole(a);
  const changed = base && isOpenChange(a) ? differences(base, a) : [];
  const facts = [...FIELDS[a.role]]
    .filter((key) => key !== 'noPermitWhy' || a.form.permit === 'no')
    .filter((key) => !['plate', 'model'].includes(key) || hasMotor(a.form.vehicle ?? 'motorbike'))
    .map((key) => ({
      key,
      label: labelOf(key),
      value: show(key, a.form, names, false),
      before: base && changed.includes(key) ? show(key, base.form, names, false) : null,
    }));
  const ends = (x: ApplicationDoc) => {
    const id = idEnds(vault, x);
    return id ? maskCode(id) : 'Not given';
  };
  facts.splice(a.role === 'business' ? 4 : 1, 0, {
    key: 'idNumber',
    label: labelOf('idNumber'),
    value: ends(full),
    before: base && changed.includes('idNumber') ? ends(base) : null,
  });
  return {
    ...rowOf(a, person(a), email(a.reviewerId), names, full),
    accountId: a.accountId,
    subjectId: a.businessId ?? a.riderId ?? base?.businessId ?? base?.riderId ?? null,
    facts,
    pin: a.form.pin ?? null,
    documents: full.documents.map((d) => ({
      type: d.type,
      at: new Date(d.at).toISOString(),
      isNew: a.kind === 'change' && a.documents.some((x) => x.fileKey === d.fileKey),
    })),
    gaps: Object.keys(gapsOf(full)).map((key) => ({ key, label: labelOf(key) })),
    flags,
    asked: a.asked.map(labelOf),
    note: a.note ?? null,
    events: events.map((e) => ({
      at: e.at.toISOString(),
      status: e.to,
      from: e.from ?? null,
      note: e.note ?? null,
      detail: e.detail ?? null,
      by:
        e.byKind === 'staff'
          ? (e.by ?? 'KIOSK')
          : e.byKind === 'applicant'
            ? 'The applicant'
            : 'KIOSK, by itself',
    })),
    decidedBy: email(a.decidedBy),
    decidedAt: a.decidedAt?.toISOString() ?? null,
    grant: grant?.status ?? null,
  };
}

/** In full, for someone who gave a reason. */
export async function privateDetails(vault: Vault, a: ApplicationDoc) {
  const [person, names] = await Promise.all([Account.findById(a.accountId), categoryNames()]);
  const base = await baseOf(a);
  const sealed = a.idSealed ?? base?.idSealed;
  return [
    {
      label: 'Signs in with',
      value: person && !person.phone.startsWith('deleted:') ? formatPhone(person.phone) : 'Not given',
    },
    { label: labelOf('idNumber'), value: sealed ? vault.decrypt(sealed, 'national-id') : 'Not given' },
    ...FIELDS[a.role]
      .filter((key) => (PRIVATE as readonly string[]).includes(key))
      .map((key) => ({ label: labelOf(key), value: show(key, a.form, names, true) })),
  ];
}
export const documentOf = async (a: ApplicationDoc, type: DocumentType) => {
  const base = await baseOf(a);
  return (base ? merged(base, a) : a).documents.find((d) => d.type === type);
};

// ---- Worth a look ----

const FAR_KM = 5;
type Flag = AdminApplication['flags'][number];
/**
 * What this registration shares with another, or what doesn't fit. Each has an ordinary explanation, which is given
 * with it. A person looks, asks and decides: nothing here refuses anybody.
 */
async function flagsOf(a: ApplicationDoc): Promise<Flag[]> {
  const { form } = a;
  const [person, before, centre] = await Promise.all([
    Account.findById(a.accountId),
    ApplicationEvent.count({ applicationId: a.id, to: 'rejected' }),
    centres(),
  ]);
  const own = [a.role === 'business' ? form.mpesaPhone : form.payPhone].flatMap((p) =>
    p ? (normalisePhone(p) ?? []) : [],
  );
  const others = await Application.find({
    accountId: { $ne: a.accountId },
    status: { $ne: 'draft' },
    kind: 'registration',
    $or: [
      ...(a.idHash ? [{ idHash: a.idHash }] : []),
      ...own.flatMap((phone) => PHONES.map((key) => ({ [`form.${key}`]: phone }))),
      { id: '' },
    ],
  }).limit(40);
  const say = (list: ApplicationDoc[]) =>
    list
      .slice(0, 5)
      .map((x) => `${titleOf(x, 'A rider')} (${x.reference}, ${words(x.status).toLowerCase()})`)
      .join(', ');
  const flags: Flag[] = [];
  const add = (title: string, detail: string, innocent: string) => flags.push({ title, detail, innocent });

  const sameId = a.idHash ? others.filter((x) => x.idHash === a.idHash) : [];
  if (sameId.length)
    add(
      'The same ID number is on another registration',
      say(sameId),
      'Someone may run a shop and ride, or have changed their phone number.',
    );
  const numbers = (x: RegistrationForm) => PHONES.flatMap((k) => (x[k] ? (normalisePhone(x[k]) ?? []) : []));
  const samePhone = others.filter((x) => numbers(x.form).some((n) => own.includes(n)));
  if (samePhone.length)
    add(
      'Their M-Pesa number is on another registration',
      say(samePhone),
      'Families and partners share a number.',
    );
  if (own[0] && person && own[0] !== person.phone)
    add(
      'They sign in with another number than their M-Pesa number',
      'Only the number they sign in with was proved with a code.',
      'Many people keep one line for M-Pesa. Call it to be sure.',
    );
  const fullName = a.role === 'business' ? form.ownerName : form.legalName;
  const parts = (v: string) => v.toLowerCase().split(/\s+/);
  if (fullName && person?.name && !parts(person.name).some((p) => parts(fullName).includes(p)))
    add(
      'The name on the account is another one',
      person.name,
      'The account may have a nickname, or the shop’s name.',
    );
  if (a.role === 'business') {
    const [shops, close] = await Promise.all([
      Business.find({
        $or: [
          ...(form.till ? [{ till: form.till }] : []),
          ...(form.kraPin ? [{ kraPin: form.kraPin.toUpperCase() }] : []),
          { name: form.name ?? '', estate: form.estate ?? '' },
        ],
        ...(a.businessId && { id: { $ne: a.businessId } }),
      }).limit(20),
      a.kind === 'change' ? registrationOf(a.accountId, 'business') : null,
    ]);
    const mine = close?.businessId ?? a.businessId;
    const strangers = shops.filter((s) => s.id !== mine && (!mine || s.parentId !== mine));
    const same = (what: string, fits: (s: (typeof shops)[number]) => boolean, innocent: string) => {
      const found = strangers.filter(fits);
      if (found.length)
        add(
          what,
          found
            .map((s) => `${s.name}, ${s.estate}`)
            .slice(0, 5)
            .join('; '),
          innocent,
        );
    };
    same(
      'Another business is paid to the same number',
      (s) => s.till === form.till,
      'One owner may have two shops.',
    );
    same(
      'Another business has the same KRA PIN',
      (s) => s.kraPin === form.kraPin?.toUpperCase(),
      'A company registers all its shops with one PIN.',
    );
    same(
      'A business with this name is already in this estate',
      (s) => s.name === form.name && s.estate === form.estate,
      'Common names repeat. It can also be the same shop, registered twice.',
    );
    if (form.pin && form.estate) {
      const km = distanceKm([form.pin.lng, form.pin.lat], centre(form.estate));
      if (km > FAR_KM)
        add(
          `The place on the map is ${km.toFixed(0)} km from ${form.estate}`,
          'The estate decides the delivery price for customers.',
          'The pin may have been placed at home.',
        );
    }
    if (form.permit === 'no')
      add('No business permit', form.noPermitWhy ?? '', 'Some small traders pay a daily fee instead.');
  } else if (form.plate) {
    const plate = form.plate.toUpperCase().replace(/\s/g, '');
    const same = await Rider.find({
      $sql: sql`upper(replace(plate, ' ', '')) = ${plate}`,
      accountId: { $ne: a.accountId },
    }).limit(5);
    if (same.length) {
      const names = await Account.find({ id: { $in: same.map((r) => r.accountId) } });
      add(
        'Another rider has the same number plate',
        names.map((n) => n.name || 'No name').join(', '),
        'Two people may share a motorbike in shifts.',
      );
    }
  }
  if (before)
    add(
      before === 1 ? 'It was turned down once before' : `It was turned down ${before} times before`,
      'The history below says why.',
      'Most people fix what was wrong and send it again.',
    );
  return flags;
}
