// Invariant: a page refresh touches only the blocks between the unchanged start and the unchanged end of the post.

import { expect, it } from "vitest";
import { commonEnds } from "../src/common-ends";
import { planRefresh } from "../src/served-blocks";

const COMMON_ENDS: [before: string[], after: string[], prefix: number, suffix: number][] = [
  [[], [], 0, 0],
  [["a"], ["a"], 1, 0],
  [["a", "b", "c"], ["a", "B", "c"], 1, 1],
  [["a", "a"], ["a"], 1, 0],
  [["a", "b"], ["x", "y"], 0, 0],
  [["a", "b", "c"], ["c"], 0, 1],
];

it("shared leading and trailing items are counted without counting an item twice", () => {
  for (const [before, after, prefix, suffix] of COMMON_ENDS) {
    expect(commonEnds(before, after), `${before} -> ${after}`).toEqual({ prefix, suffix });
  }
});

it("an edited block is replaced in place and every other block is kept with its new tags", () => {
  const plan = planRefresh(["h", "p1", "p2", "samples"], ["h", "p1-edited", "p2", "samples"]);

  expect(plan).toEqual({
    inserted: [1],
    insertBefore: 2,
    kept: [[0, 0], [2, 2], [3, 3]],
    removed: [1],
  });
});

it("a removed block is only removed, and a block split in two is inserted before the unchanged end", () => {
  expect(planRefresh(["h", "p", "samples"], ["h", "samples"])).toEqual({
    inserted: [],
    insertBefore: 2,
    kept: [[0, 0], [2, 1]],
    removed: [1],
  });
  expect(planRefresh(["h", "p", "samples"], ["h", "p-a", "p-b", "samples"])).toEqual({
    inserted: [1, 2],
    insertBefore: 2,
    kept: [[0, 0], [2, 3]],
    removed: [1],
  });
});

it("a page that shares no trailing block with the fresh one appends at the end", () => {
  expect(planRefresh(["a"], ["a", "b"])).toEqual({
    inserted: [1],
    insertBefore: null,
    kept: [[0, 0]],
    removed: [],
  });
});

it("an unchanged page keeps every block and inserts nothing", () => {
  const plan = planRefresh(["h", "p", "samples"], ["h", "p", "samples"]);

  expect(plan.removed).toEqual([]);
  expect(plan.inserted).toEqual([]);
  expect(plan.kept).toHaveLength(3);
});
