import type { FaultKind } from '@kiosk/shared-types';
import type { Logger } from 'pino';
import { Fault } from '../models/ops';

/** A flood of one problem must not fill the database. */
const PER_MINUTE = 100;

/** Takes out anything long enough to be a phone number, code, PIN, id or token. */
export const clean = (text: string, max: number) =>
  text
    .replace(/[A-Za-z0-9_-]{32,}/g, '#')
    .replace(/\b[0-9a-f]{24}\b/gi, '#')
    .replace(/\d{4,}/g, '#')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '#')
    .slice(0, max);

export interface FaultInfo {
  message?: string;
  detail?: string;
  requestId?: string;
  version?: string;
}
export type Report = (kind: FaultKind, err: unknown, info?: FaultInfo) => Promise<void>;

/** Logs a failure and counts it, so the monitor can tell staff. Never throws. */
export function createReport(logger: Logger, version?: string): Report {
  let minute = 0;
  let used = 0;
  return async (kind, err, info = {}) => {
    const message = info.message ?? (err instanceof Error ? err.message : String(err));
    logger.error({ err, kind, requestId: info.requestId }, message);
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) [minute, used] = [now, 0];
    if (++used > PER_MINUTE) return;
    const why = info.detail ?? (err instanceof Error ? (info.message ? err.message : err.stack) : undefined);
    await Fault.create({
      kind,
      message: clean(message, 200),
      ...(why && { detail: clean(why, 2000) }),
      requestId: info.requestId,
      version: info.version ?? version,
    }).catch((e: unknown) => logger.error({ err: e }, 'Could not record a failure'));
  };
}
