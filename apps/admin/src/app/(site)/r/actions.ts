'use server';

import { recipientLinkBody, recipientReportBody, recipientView, type RecipientView } from '@kiosk/validation';
import type { RecipientReport } from '@kiosk/shared-types';
import { ApiFailure, call } from '@/lib/api';

export type Answer = { order: RecipientView } | { error: string; ended: boolean };
const NO_LINK = {
  error: 'This link isn’t complete. Open it again from the message you were sent.',
  ended: true,
};

async function ask(path: string, body: object | undefined): Promise<Answer> {
  if (!body) return NO_LINK;
  try {
    return { order: await call('POST', `/v1/recipient/${path}`, recipientView, body, null) };
  } catch (e) {
    if (e instanceof ApiFailure) return { error: e.message, ended: e.status === 404 };
    throw e;
  }
}
export const openLink = async (token: string) => ask('order', recipientLinkBody.safeParse({ token }).data);
export const report = async (token: string, what: RecipientReport) =>
  ask('report', recipientReportBody.safeParse({ token, what }).data);
