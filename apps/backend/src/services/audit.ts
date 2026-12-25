import type { Subject } from '@kiosk/shared-types';
import { type Tx } from '../db';
import { AuditLog } from '../models/admin';

/** What an entry was about, and what it changed. */
export interface About {
  subject?: readonly [Subject, string] | undefined;
  reason?: string | undefined;
  before?: unknown;
  after?: unknown;
  approvalId?: string | undefined;
  /** Someone's private details were seen. */
  sensitive?: boolean | undefined;
}
export interface AuditEntry extends About {
  actor: string;
  actorRole?: string | undefined;
  actorId?: string | undefined;
  sessionId?: string | undefined;
  action: string;
  target: string;
  ip?: string | undefined;
  agent?: string | undefined;
  outcome: 'ok' | 'denied' | 'failed';
}

/** Pass the transaction's session so a change and its audit entry are saved together or not at all. */
export async function audit({ subject, ...entry }: AuditEntry, session?: Tx): Promise<void> {
  await AuditLog.create(
    { ...entry, ...(subject && { subjectKind: subject[0], subjectId: subject[1] }) },
    { session },
  );
}
