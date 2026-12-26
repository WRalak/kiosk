import {
  APPLICANTS,
  APPLICATION_KINDS,
  APPLICATION_STATUSES,
  DELIVERY_MODES,
  DOCUMENT_TYPES,
  GRANT_STATUSES,
  hasMotor,
  REQUIRED_DOCUMENTS,
  riderDocuments,
  VEHICLES,
  type Applicant,
  type DocumentType,
} from '@kiosk/shared-types';
import { z } from 'zod';
import { nationalId, pinPoint, plateNumber, sentDocuments, taxNumber, tillNumber } from './auth';
import { categoryKey, estate, isoDate, objectId, phoneInput, timeOfDay } from './common';

const name = z.string().trim().min(3).max(80);
const email = z.union([z.literal(''), z.email().max(254)]).default('');
/** Checked even while other fields still have something wrong, so each page of the form can say what it lacks. */
const always = (path: string, message: string) => ({ path: [path], message, when: () => true });
const OTHER = 'Give somebody else’s number';
const place = z.string().trim().min(2).max(60);

/** Everything a business is asked, once it is sent. The ID number travels apart from the rest. */
export const businessRegistration = z
  .object({
    ownerName: name,
    /** Registered for M-Pesa in the owner's name. */
    mpesaPhone: phoneInput,
    email,
    name: z.string().trim().min(2).max(80),
    category: categoryKey,
    subcategories: z.array(categoryKey).max(12).default([]),
    /** For customers with an order; it can be a shop line. */
    phone: phoneInput,
    altName: name,
    altPhone: phoneInput,
    estate,
    town: place,
    county: place,
    landmark: z.string().trim().min(3).max(160),
    pin: pinPoint,
    opensAt: timeOfDay,
    closesAt: timeOfDay,
    deliveryModes: z.array(z.enum(DELIVERY_MODES)).min(1).max(DELIVERY_MODES.length),
    tillKind: z.enum(['till', 'paybill']),
    till: tillNumber,
    kraPin: taxNumber,
    permit: z.enum(['yes', 'no']),
    /** Why the county asks no permit of this shop. Staff decide whether that is right. */
    noPermitWhy: z.string().trim().max(300).default(''),
  })
  .refine((b) => b.opensAt !== b.closesAt, always('closesAt', 'Choose different times'))
  .refine(
    (b) => b.permit !== 'no' || String(b.noPermitWhy ?? '').trim().length >= 10,
    always('noPermitWhy', 'Say why the shop has no permit'),
  )
  .refine((b) => !b.altPhone || b.altPhone !== b.mpesaPhone, always('altPhone', OTHER));
export type BusinessRegistration = z.output<typeof businessRegistration>;

export const riderRegistration = z
  .object({
    legalName: name,
    email,
    /** Where they live. */
    estate,
    home: z.string().trim().min(3).max(160),
    /** Where they want to work. */
    areas: z.array(estate).min(1).max(40),
    vehicle: z.enum(VEHICLES),
    plate: z.union([z.literal(''), plateNumber]).default(''),
    /** Make, model and colour. */
    model: z.string().trim().max(60).default(''),
    emergencyName: name,
    emergencyPhone: phoneInput,
    kinName: name,
    kinPhone: phoneInput,
    kinRelation: z.string().trim().min(3).max(40),
    payName: name,
    /** The M-Pesa number they are paid on. */
    payPhone: phoneInput,
  })
  .refine((r) => !hasMotor(r.vehicle) || r.plate !== '', always('plate', 'Enter a plate like KMFA 123B'))
  .refine(
    (r) => !hasMotor(r.vehicle) || String(r.model ?? '').trim().length >= 2,
    always('model', 'Enter the make and model'),
  )
  .refine((r) => !r.emergencyPhone || r.emergencyPhone !== r.payPhone, always('emergencyPhone', OTHER));
export type RiderRegistration = z.output<typeof riderRegistration>;

const typed = z.string().max(300).optional();
/** The same fields as they stand while someone is still typing. Anything not named here is refused. */
export const registrationForm = z.strictObject({
  ownerName: typed,
  mpesaPhone: typed,
  email: typed,
  name: typed,
  category: typed,
  subcategories: z.array(z.string().max(40)).max(12).optional(),
  phone: typed,
  altName: typed,
  altPhone: typed,
  estate: typed,
  town: typed,
  county: typed,
  landmark: typed,
  pin: pinPoint.optional(),
  opensAt: typed,
  closesAt: typed,
  deliveryModes: z.array(z.enum(DELIVERY_MODES)).max(DELIVERY_MODES.length).optional(),
  tillKind: z.enum(['till', 'paybill']).optional(),
  till: typed,
  kraPin: typed,
  permit: z.enum(['yes', 'no']).optional(),
  noPermitWhy: typed,
  legalName: typed,
  home: typed,
  areas: z.array(z.string().max(60)).max(40).optional(),
  vehicle: z.enum(VEHICLES).optional(),
  plate: typed,
  model: typed,
  emergencyName: typed,
  emergencyPhone: typed,
  kinName: typed,
  kinPhone: typed,
  kinRelation: typed,
  payName: typed,
  payPhone: typed,
});
export type RegistrationForm = z.infer<typeof registrationForm>;
/** The papers this applicant has to send. */
export const neededDocuments = (role: Applicant, form: RegistrationForm): readonly DocumentType[] =>
  role === 'business'
    ? REQUIRED_DOCUMENTS.business.filter((d) => d !== 'business_permit' || form.permit !== 'no')
    : riderDocuments(form.vehicle ?? 'motorbike');
/** What staff can point at when they ask for more. */
export const REGISTRATION_FIELDS = Object.keys(registrationForm.shape) as (keyof RegistrationForm)[];
export const askable = z.enum([...REGISTRATION_FIELDS, 'idNumber', ...DOCUMENT_TYPES] as unknown as [
  string,
  ...string[],
]);

export const registrationParams = z.object({ role: z.enum(APPLICANTS), kind: z.enum(APPLICATION_KINDS) });
export const saveRegistrationBody = z.strictObject({
  step: z.number().int().min(0).max(12),
  form: registrationForm,
  /** Left out when it hasn't changed. It is never sent back whole. */
  idNumber: nationalId.optional(),
  documents: sentDocuments,
});

export const registrationEvent = z.object({
  at: isoDate,
  status: z.enum(APPLICATION_STATUSES),
  note: z.string().nullable(),
});
export const registration = z.object({
  reference: z.string(),
  role: z.enum(APPLICANTS),
  kind: z.enum(APPLICATION_KINDS),
  status: z.enum(APPLICATION_STATUSES),
  step: z.number().int(),
  form: registrationForm,
  /** The last three digits, so the person knows which one was sent. */
  idEnds: z.string().nullable(),
  documents: z.array(z.enum(DOCUMENT_TYPES)),
  /** What staff asked to be put right. */
  asked: z.array(z.string()),
  note: z.string().nullable(),
  submittedAt: isoDate.nullable(),
  decidedAt: isoDate.nullable(),
  savedAt: isoDate,
  /** Oldest first. */
  events: z.array(registrationEvent),
});
export type Registration = z.output<typeof registration>;
export const registrationResponse = z.object({
  registration: registration.nullable(),
  /** New details waiting for a check. The approved ones stay in force until then. */
  change: registration.nullable(),
});

export const notice = z.object({
  id: objectId,
  at: isoDate,
  title: z.string(),
  body: z.string(),
  path: z.string().nullable(),
  read: z.boolean(),
});
export const noticesResponse = z.object({ notices: z.array(notice), unread: z.number().int() });

// ---- For staff ----

export const applicationsQuery = z.strictObject({
  role: z.enum(APPLICANTS),
  view: z.string().max(30).default('waiting'),
  q: z.string().trim().max(80).default(''),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const applicationRow = z.object({
  id: objectId,
  reference: z.string(),
  role: z.enum(APPLICANTS),
  kind: z.enum(APPLICATION_KINDS),
  status: z.enum(APPLICATION_STATUSES),
  /** The shop, or the rider. */
  title: z.string(),
  applicant: z.string(),
  phone: z.string(),
  about: z.string(),
  submittedAt: isoDate.nullable(),
  updatedAt: isoDate,
  reviewer: z.string().nullable(),
  missing: z.number().int(),
});
export const applicationsResponse = z.object({
  rows: z.array(applicationRow),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** How many stand at each status. */
  counts: z.record(z.string(), z.number().int()),
});
export type ApplicationRow = z.output<typeof applicationRow>;
export const adminApplication = applicationRow.extend({
  accountId: objectId,
  /** The business or rider it made. Null for one that was never sent. */
  subjectId: objectId.nullable(),
  /** With numbers, emails and homes hidden. "See private details" shows them, and is recorded. */
  facts: z.array(
    z.object({ key: z.string(), label: z.string(), value: z.string(), before: z.string().nullable() }),
  ),
  pin: z.object({ lng: z.number(), lat: z.number() }).nullable(),
  documents: z.array(z.object({ type: z.enum(DOCUMENT_TYPES), at: isoDate.nullable(), isNew: z.boolean() })),
  /** What still has to come before it can be approved. */
  gaps: z.array(z.object({ key: z.string(), label: z.string() })),
  /** Worth a look, with what may be behind it. Never a reason by itself. */
  flags: z.array(z.object({ title: z.string(), detail: z.string(), innocent: z.string() })),
  asked: z.array(z.string()),
  note: z.string().nullable(),
  events: z.array(
    registrationEvent.extend({
      from: z.enum(APPLICATION_STATUSES).nullable(),
      by: z.string(),
      detail: z.string().nullable(),
    }),
  ),
  decidedBy: z.string().nullable(),
  decidedAt: isoDate.nullable(),
  grant: z.enum(GRANT_STATUSES).nullable(),
});
export type AdminApplication = z.output<typeof adminApplication>;

const toThem = z.string().trim().min(5, 'Say what to do; the applicant sees this').max(300);
export const applicationActBody = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('start') }),
  z.strictObject({ do: z.literal('ask'), note: toThem, asked: z.array(askable).max(20).default([]) }),
  z.strictObject({ do: z.literal('approve'), checked: z.array(z.string().max(20)).max(10) }),
  z.strictObject({ do: z.literal('reject'), note: toThem }),
  z.strictObject({ do: z.literal('suspend'), note: toThem }),
  z.strictObject({ do: z.literal('reactivate'), note: toThem }),
  z.strictObject({ do: z.literal('deactivate'), note: toThem }),
]);
export type ApplicationAct = z.output<typeof applicationActBody>;
export const applicationActResponse = z.object({ id: objectId, status: z.enum(APPLICATION_STATUSES) });
export const applicationDocumentBody = z.strictObject({ type: z.enum(DOCUMENT_TYPES) });
export type Notices = z.output<typeof noticesResponse>;
export type Registrations = z.output<typeof registrationResponse>;
