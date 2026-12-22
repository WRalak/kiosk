import type { Request } from 'express';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * The random id the app made for itself. Anyone can send any id, so it only ever adds to other signals and
 * never proves who someone is.
 */
export const deviceOf = (req: Request): string | undefined => {
  const id = req.get('x-device-id');
  return id && UUID.test(id) ? id.toLowerCase() : undefined;
};
