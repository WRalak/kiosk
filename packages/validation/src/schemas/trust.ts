import {
  ACTORS,
  APPEALS,
  AT_FAULT,
  DECIDABLE,
  DISPUTE_CATEGORY_KEYS,
  DISPUTE_DECISION_KEYS,
  LIMITS,
  ORDER_EVENT_KEYS,
  PAYMENT_METHODS,
  RISK_OUTCOME_KEYS,
  RISK_RULE_KEYS,
  RISK_SUBJECTS,
} from '@kiosk/shared-types';
import { z } from 'zod';
import { isoDate, money, objectId } from './common';
import { paged, reason } from './console';
import { fileKey } from './money';

const count = z.number().int();

// ---- In the apps ----

const theirWords = z.string().trim().min(10, 'Tell us a little more').max(1000);
const files = z.array(fileKey).max(5).default([]);
export const disputeBody = z.strictObject({
  category: z.enum(DISPUTE_CATEGORY_KEYS),
  orderId: objectId.optional(),
  message: theirWords,
  /** Photos or papers, uploaded first with the purpose `evidence`. */
  files,
});
export const disputeMessageBody = z
  .strictObject({ message: z.string().trim().max(1000).default(''), files })
  .refine((b) => b.message.length >= 2 || b.files.length, { message: 'Write something, or add a photo' });
export const appealBody = z.strictObject({ about: z.enum(['limits', 'suspension']), message: theirWords });
export const disputeAppealBody = z.strictObject({ message: theirWords });

const problem = z.object({
  id: objectId,
  reference: z.string(),
  /** `asked` is KIOSK asking for this person's side of something. */
  kind: z.enum(['dispute', 'appeal', 'asked']),
  category: z.enum(DISPUTE_CATEGORY_KEYS).nullable(),
  about: z.enum(APPEALS).nullable(),
  order: z.object({ id: objectId, number: z.string() }).nullable(),
  message: z.string(),
  /** `sent`: nobody has answered yet. `waiting`: KIOSK is waiting for this person. */
  status: z.enum(['sent', 'looking', 'waiting', 'decided']),
  decision: z.enum(DISPUTE_DECISION_KEYS).nullable(),
  at: isoDate,
  updatedAt: isoDate,
});
export const problemsResponse = z.object({ problems: z.array(problem) });
export const problemResponse = problem.extend({
  /** Why it was decided so, in KIOSK's words. */
  outcome: z.string().nullable(),
  decidedAt: isoDate.nullable(),
  /** What was said, oldest first. Notes that staff keep for themselves aren't here. */
  thread: z.array(z.object({ from: z.enum(['you', 'kiosk']), text: z.string(), at: isoDate })),
  files: z.array(z.object({ id: objectId, url: z.string().nullable(), pdf: z.boolean(), at: isoDate })),
  refunds: z.array(z.object({ amount: money, status: z.string(), at: isoDate })),
  canWrite: z.boolean(),
  canWithdraw: z.boolean(),
  /** Until when the decision can be appealed. Null when it can't. */
  appealUntil: isoDate.nullable(),
  appealId: objectId.nullable(),
});
export const disputableQuery = z.strictObject({ order: objectId.optional() });
export const disputableResponse = z.object({
  categories: z.array(z.enum(DISPUTE_CATEGORY_KEYS)),
  days: count,
  orders: z.array(
    z.object({ id: objectId, number: z.string(), with: z.string(), total: money, at: isoDate }),
  ),
});
export const standingResponse = z.object({
  /** What KIOSK has stopped this account doing, why, and until when. */
  limits: z
    .object({ what: z.array(z.enum(LIMITS)), reason: z.string(), until: isoDate.nullable() })
    .nullable(),
  /** The shop or the rider, when it is paused or closed. */
  suspension: z.object({ name: z.string(), reason: z.string(), closed: z.boolean() }).nullable(),
  /** Whether each can be asked about now. */
  canAppeal: z.object({ limits: z.boolean(), suspension: z.boolean() }),
  problems: z.array(problem),
});
export type Problem = z.infer<typeof problem>;
export type ProblemResponse = z.infer<typeof problemResponse>;
export type StandingResponse = z.infer<typeof standingResponse>;

export const receiptResponse = z.object({
  number: z.string(),
  placedAt: isoDate,
  finishedAt: isoDate.nullable(),
  business: z.object({ name: z.string(), estate: z.string() }),
  items: z.array(z.object({ name: z.string(), qty: count, unitPrice: money, total: money })),
  subtotal: money,
  deliveryFee: money,
  serviceFee: money,
  discount: money,
  credit: money,
  total: money,
  paid: z.object({
    method: z.enum(PAYMENT_METHODS),
    /** Only what the server has confirmed. */
    status: z.enum(['paid', 'refunded', 'not_paid']),
    receipt: z.string().nullable(),
    at: isoDate.nullable(),
  }),
  refunds: z.array(z.object({ amount: money, status: z.string(), at: isoDate })),
  /** What wasn't there, and what came instead. */
  missing: z
    .array(z.object({ name: z.string(), qty: count, instead: z.string().nullable(), off: money }))
    .default([]),
});

export const priceHistory = z.object({
  changes: z.array(
    z.object({
      id: objectId,
      product: z.string(),
      what: z.string(),
      before: money.nullable(),
      after: money.nullable(),
      jump: z.boolean(),
      by: z.string(),
      at: isoDate,
    }),
  ),
});

// ---- In the console ----

const timeline = z.array(
  z.object({
    kind: z.enum(ORDER_EVENT_KEYS),
    value: z.string().nullable(),
    byKind: z.enum(ACTORS),
    by: z.string(),
    metres: count.nullable(),
    at: isoDate,
  }),
);
export const orderRecord = z.object({ events: timeline });
export const disputeEvidence = z.object({
  reference: z.string().nullable(),
  category: z.enum(DISPUTE_CATEGORY_KEYS).nullable(),
  decision: z.enum(DISPUTE_DECISION_KEYS).nullable(),
  atFault: z.enum(AT_FAULT).nullable(),
  decidedBy: z.string().nullable(),
  appeal: z
    .object({
      about: z.enum(APPEALS),
      /** The dispute it is about, or null for an account. */
      of: z.object({ id: objectId, reference: z.string() }).nullable(),
      madeBy: z.string().nullable(),
      /** Why the person asking can't decide it, or null. */
      whyNot: z.string().nullable(),
      still: z.string().nullable(),
    })
    .nullable(),
  appealedIn: z.object({ id: objectId, reference: z.string(), status: z.string() }).nullable(),
  files: z.array(z.object({ id: objectId, pdf: z.boolean(), at: isoDate, from: z.string() })),
  /** Other sides that KIOSK asked for, and the dispute this one belongs to. */
  sides: z.array(
    z.object({
      id: objectId,
      reference: z.string(),
      role: z.string(),
      name: z.string(),
      answered: z.boolean(),
    }),
  ),
  sideOf: z.object({ id: objectId, reference: z.string() }).nullable(),
  /** What the records say, in words. `for` is whom it speaks for, when it speaks for anyone. */
  facts: z.array(z.object({ text: z.string(), supports: z.enum(AT_FAULT).nullable() })),
  /** How earlier ones by the same person ended. */
  earlier: z.object({ made: count, agreed: count, notAgreed: count }),
  order: z
    .object({
      id: objectId,
      number: z.string(),
      total: money,
      refundable: money,
      cash: z.boolean(),
      events: timeline,
      payments: z.array(
        z.object({
          id: objectId,
          amount: money,
          status: z.string(),
          receipt: z.string().nullable(),
          verifiedAt: isoDate.nullable(),
          simulated: z.boolean(),
          at: isoDate,
        }),
      ),
      refunds: z.array(
        z.object({ id: objectId, amount: money, status: z.string(), reason: z.string(), at: isoDate }),
      ),
      photo: z.boolean(),
      /** Whether there is a trail, and whether this person may open it. */
      trail: z.enum(['none', 'hidden', 'open']),
      /** Everything said about this order, to anyone. */
      messages: z.array(
        z.object({ at: isoDate, from: z.string(), to: z.string(), how: z.string(), text: z.string() }),
      ),
    })
    .nullable(),
});
export type DisputeEvidence = z.infer<typeof disputeEvidence>;
const place = z.object({ lng: z.number(), lat: z.number() });
export const trailResponse = z.object({
  shop: place,
  door: place,
  points: z.array(place.extend({ at: isoDate })),
  /** The longest the phone was quiet, in minutes. */
  gap: count,
});
export const decideBody = z.strictObject({
  decision: z.enum(DECIDABLE),
  atFault: z.enum(AT_FAULT),
  /** Told to the person, word for word. */
  text: z.string().trim().min(10, 'Explain it to them').max(600),
  /** Recommends money back. Someone else decides that. */
  refund: money.min(1).optional(),
});
export const askSideBody = z.strictObject({
  who: z.enum(['customer', 'business', 'rider']),
  text: z.string().trim().min(10).max(600),
});

const assessment = z.object({
  id: objectId,
  subject: z.object({ kind: z.enum(RISK_SUBJECTS), id: z.string(), name: z.string() }),
  score: count,
  level: z.enum(['look', 'high', 'low']),
  signs: z.array(
    z.object({
      rule: z.enum(RISK_RULE_KEYS),
      label: z.string(),
      counts: z.string(),
      innocent: z.string(),
      count,
      from: count,
      days: count,
      points: count,
    }),
  ),
  at: isoDate,
  seenAt: isoDate,
  outcome: z.enum(RISK_OUTCOME_KEYS).nullable(),
  note: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: isoDate.nullable(),
  caseId: objectId.nullable(),
});
export const adminAssessments = paged(assessment).extend({
  open: count,
  on: z.boolean(),
  look: count,
  high: count,
  lastRun: isoDate.nullable(),
});
export const adminAssessment = assessment.extend({
  /** What was made of the same person before. */
  earlier: z.array(
    z.object({
      id: objectId,
      score: count,
      outcome: z.string(),
      note: z.string(),
      by: z.string(),
      at: isoDate,
    }),
  ),
});
export type AdminAssessment = z.infer<typeof adminAssessment>;
export const assessBody = z.strictObject({ outcome: z.enum(RISK_OUTCOME_KEYS), reason });
export const countedResponse = z.object({ ok: z.literal(true), found: count });
