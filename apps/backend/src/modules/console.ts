import { hasPower, here, type AdminPower } from '@kiosk/shared-types';
import type { Request } from 'express';
import mongoose, { type ClientSession } from 'mongoose';
import { forbidden } from '../http/errors';
import { adminOf } from '../middleware/auth';
import { audit } from '../services/audit';

export const PAGE = 25;
export const paging = (page: number) => ({ skip: (page - 1) * PAGE, limit: PAGE });
/** Text from a search box, safe to use as a pattern. */
export const like = (q: string) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
/** 0712… as people type it, matched against 254712… as it is stored. */
export const phoneLike = (q: string) =>
  like(q.replace(/\D/g, '').replace(/^0/, here().phone.prefix) || '\u0000');

const entry = (req: Request, action: string, target: string) => {
  const { user } = adminOf(req);
  return { actor: user.email, actorRole: user.role, action, target, ip: req.ip };
};

/** Some actions need more than being able to open the page. Refusals are recorded. */
export async function needPower(req: Request, power: AdminPower): Promise<void> {
  if (hasPower(adminOf(req).user.role, power)) return;
  await audit({ ...entry(req, `Tried to use ${power}`, req.path), outcome: 'denied' });
  throw forbidden('Your role can open this page but can’t do that.');
}

export const record = (req: Request, action: string, target: string, session?: ClientSession) =>
  audit({ ...entry(req, action, target), outcome: 'ok' }, session);

/** Makes a change and its audit entry together, or neither. */
export const act = <T>(
  req: Request,
  action: string,
  target: string,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> =>
  mongoose.connection.transaction(async (session) => {
    const result = await work(session);
    await record(req, action, target, session);
    return result;
  });
