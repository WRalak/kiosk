/** On a badge. More than nine is "9+", which keeps it round. */
export const badgeText = (n: number): string => (n > 9 ? '9+' : String(n));

/** About how wide a letter is, against its size. Bold letters of the widest language here. */
const LETTER = 0.6;
/**
 * How far the words under the icons may grow with the phone's own text size. All of them grow alike, as far as the
 * longest one still fits: a cut-off word says less than a smaller one. On the narrowest phones they give a little.
 */
export const labelScale = (width: number, labels: readonly string[], size = 12): number => {
  const longest = Math.max(1, ...labels.map((l) => l.length));
  return Math.min(1.5, Math.max(0.9, (width - 4) / (longest * size * LETTER)));
};
