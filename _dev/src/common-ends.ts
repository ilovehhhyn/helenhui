// Measures how many leading and trailing items two lists share, the first step of matching blocks across one edit.

/** The number of equal items at the start and at the end of two lists, never counting an item twice. */
export type CommonEnds = Readonly<{ prefix: number; suffix: number }>;

export function commonEnds(before: readonly string[], after: readonly string[]): CommonEnds {
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return { prefix, suffix };
}
