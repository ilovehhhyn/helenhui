// Plans how a page's served blocks change into freshly served ones, keeping every block that a save did not touch.

import { commonEnds } from "./common-ends";

/** The attribute that names a served block by its source HTML. */
export const BLOCK_KEY = "data-post-block";

/** Index pairs and lists that turn the page's blocks into the fresh ones. All indexes are positions in the two key lists. */
export type RefreshPlan = Readonly<{
  /** Fresh blocks to insert, in order, before the page block at `insertBefore`, or at the end when it is null. */
  inserted: readonly number[];
  insertBefore: number | null;
  /** Page blocks that stay in place, each with the fresh block whose tags it takes. */
  kept: readonly (readonly [pageIndex: number, freshIndex: number])[];
  /** Page blocks to remove. */
  removed: readonly number[];
}>;

/**
 * One save changes one stretch of a post, so the blocks before and after that stretch stay in the page.
 * Keeping them leaves the scroll position, the typeset math and an open editor where they are.
 */
export function planRefresh(pageKeys: readonly string[], freshKeys: readonly string[]): RefreshPlan {
  const { prefix, suffix } = commonEnds(pageKeys, freshKeys);
  const pageTail = pageKeys.length - suffix;
  const freshTail = freshKeys.length - suffix;
  const range = (start: number, end: number): number[] =>
    Array.from({ length: Math.max(end - start, 0) }, (_item, offset) => start + offset);
  return {
    inserted: range(prefix, freshTail),
    insertBefore: suffix === 0 ? null : pageTail,
    kept: [
      ...range(0, prefix).map((index) => [index, index] as const),
      ...range(0, suffix).map((offset) => [pageTail + offset, freshTail + offset] as const),
    ],
    removed: range(prefix, pageTail),
  };
}
