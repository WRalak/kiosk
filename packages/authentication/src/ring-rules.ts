/** Rings again this often while nobody has answered, and at most this many times for the same thing. */
export const AGAIN_MS = 30_000;
export const MOST_RINGS = 6;

export interface Ringing {
  /** What was waiting last time. */
  ids: readonly string[];
  /** Rings so far for the newest of them. */
  rings: number;
  at: number;
}
export const QUIET: Ringing = { ids: [], rings: 0, at: 0 };

/** Whether to ring now. Something new always rings; what is still unanswered rings again, then gives up. */
export function nextRing(before: Ringing, ids: readonly string[], now: number): [ring: boolean, Ringing] {
  if (!ids.length) return [false, QUIET];
  if (ids.some((id) => !before.ids.includes(id))) return [true, { ids, rings: 1, at: now }];
  // Half a second early is on time: phones don't keep it exactly.
  if (before.rings < MOST_RINGS && now - before.at >= AGAIN_MS - 500)
    return [true, { ids, rings: before.rings + 1, at: now }];
  return [false, { ...before, ids }];
}
