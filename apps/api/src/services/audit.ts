import type { ClientSession } from 'mongoose';
import { AuditLog } from '../models/admin';

export interface AuditEntry {
  actor: string;
  actorRole?: string | undefined;
  action: string;
  target: string;
  ip?: string | undefined;
  outcome: 'ok' | 'denied' | 'failed';
}

/** Pass the transaction's session so a change and its audit entry are saved together or not at all. */
export async function audit(entry: AuditEntry, session?: ClientSession): Promise<void> {
  await AuditLog.create([entry], session ? { session } : {});
}
