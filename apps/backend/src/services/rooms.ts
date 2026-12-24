import type { Types } from 'mongoose';

/** Names for groups of live connections, so one sign-in or one person can be cut off everywhere at once. */
export const sessionRoom = (id: Types.ObjectId) => `session:${id}`;
export const accountRoom = (id: Types.ObjectId) => `account:${id}`;
