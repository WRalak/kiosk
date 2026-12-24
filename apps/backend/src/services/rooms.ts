/** Names for groups of live connections, so one sign-in or one person can be cut off everywhere at once. */
export const sessionRoom = (id: string) => `session:${id}`;
export const accountRoom = (id: string) => `account:${id}`;
