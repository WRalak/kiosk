import type { z } from 'zod';
import type { caseBody } from '@kiosk/validation';
import type { Tx } from '../db';
import { Case, CaseEvent } from '../models/care';
import { Counter } from '../models/commerce';

/** The next number, kept apart from the work so that two cases opened at once don't wait for each other. */
export async function nextCaseNumber(): Promise<string> {
  const next = await Counter.findOneAndUpdate(
    { id: 'case-number' },
    { $inc: { value: 1 } },
    { upsert: true },
  ).orFail();
  return `CASE-${String(next.value).padStart(4, '0')}`;
}

export async function openCase(
  number: string,
  about: z.output<typeof caseBody> & { orderId?: string | undefined },
  by: { email: string; name: string },
  session: Tx,
) {
  const { orderId, ...rest } = about;
  const made = await Case.create(
    { ...rest, ...(orderId && { orderId }), number, openedBy: by.email },
    { session },
  );
  await CaseEvent.create({ caseId: made.id, kind: 'opened', text: about.summary, by: by.name }, { session });
  return made;
}
