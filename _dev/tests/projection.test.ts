// Invariant: saving the editor's Markdown changes only the blocks whose text changed; every other byte of the post stays.

import { expect, it } from "vitest";
import { UnsupportedMarkdownError } from "../src/block-markdown";
import { keptBlocks } from "../src/projection";
import { projectPost } from "../src/projection";
import type { Projection } from "../src/projection";
import { reprojectPost } from "../src/projection";
import { sitePosts } from "./site-posts";

// Witness: the id, the class, the math span, the figure, the inner line break with an entity and the
// comment are all things a plain Markdown round trip would drop or rewrite.
const POST = [
  "<html><body>",
  '    <article class="research-article">',
  "        <h1>title</h1>",
  '        <figure class="stack"><img src="a.png" alt=""></figure>',
  '        <h2 id="first-results">Results</h2>',
  '        <p class="lede">where <span class="math-inline">$x_{i}$</span> is small</p>',
  "",
  "        <!-- keep -->",
  "        <p>second&nbsp;paragraph",
  "           on two lines</p>",
  '        <h2 id="second-results">Results</h2>',
  "    </article>",
  "</body></html>",
].join("\n");

function project(html: string): Projection {
  const projection = projectPost(html);
  if (projection === null) {
    throw new Error("the fixture must contain exactly one article");
  }
  return projection;
}

function changedLines(before: string, after: string): string[] {
  const kept = new Set(before.split("\n"));
  return after.split("\n").filter((line) => !kept.has(line));
}

it("every post of the site saves byte for byte when the document is not edited", () => {
  const posts = sitePosts();

  const saved = posts.map(({ html }) => {
    const projection = project(html);
    return reprojectPost(projection, projection.markdown).html;
  });

  expect(posts.length).toBeGreaterThan(0);
  expect(saved).toEqual(posts.map(({ html }) => html));
});

it("a block without a Markdown form is one opaque element, and inline math is one opaque piece", () => {
  const { texts } = project(POST);

  expect(texts[0]).toBe("# title");
  expect(texts[1]).toMatch(/^<HtmlBlock id="[0-9a-f]{40}" \/>$/);
  expect(texts[2]).toBe("## Results");
  expect(texts[3]).toMatch(/^where <HtmlInline id="[0-9a-f]{40}" \/> is small$/);
});

it("editing a paragraph rewrites only its line and keeps its class and its math bytes", () => {
  const projection = project(POST);

  const edited = reprojectPost(projection, projection.markdown.replace("is small", "is **tiny**"));

  expect(changedLines(POST, edited.html)).toEqual([
    '        <p class="lede">where <span class="math-inline">$x_{i}$</span> is <strong>tiny</strong></p>',
  ]);
  expect(edited.html.split("\n")).toHaveLength(POST.split("\n").length);
});

it("an edited heading keeps its id, also when its level changes", () => {
  const projection = project(POST);

  const renamed = reprojectPost(projection, projection.markdown.replace("## Results", "## Findings"));
  const deeper = reprojectPost(projection, projection.markdown.replace("## Results", "### Findings"));

  expect(changedLines(POST, renamed.html)).toEqual(['        <h2 id="first-results">Findings</h2>']);
  expect(changedLines(POST, deeper.html)).toEqual(['        <h3 id="first-results">Findings</h3>']);
});

it("deleting the first of two headings with the same text leaves the second with its own id", () => {
  const projection = project(POST);
  const withoutFirstHeading = projection.texts.filter((_text, index) => index !== 2);

  const removed = reprojectPost(projection, `${withoutFirstHeading.join("\n\n")}\n`);

  expect(removed.html).toBe(POST.replace('\n        <h2 id="first-results">Results</h2>', ""));
});

it("equal blocks are matched from both ends before the stretch that changed", () => {
  expect(keptBlocks(["a", "x", "a"], ["x", "a"])).toEqual([1, 2]);
  expect(keptBlocks(["a", "x", "a"], ["a", "x"])).toEqual([0, 1]);
  expect(keptBlocks(["a", "b", "c"], ["a", "B", "c"])).toEqual([0, undefined, 2]);
  expect(keptBlocks(["a", "b", "c"], ["c", "a", "b"])).toEqual([2, 0, 1]);
  expect(keptBlocks([], ["new"])).toEqual([undefined]);
});

it("moving a block carries its exact bytes and the comment in front of it", () => {
  const projection = project(POST);
  const [title, figure, heading, lede, second, last] = projection.texts;

  const moved = reprojectPost(
    projection,
    `${[title, second, figure, heading, lede, last].join("\n\n")}\n`,
  );

  expect(moved.html).toContain(
    "<h1>title</h1>\n\n        <!-- keep -->\n        <p>second&nbsp;paragraph\n           on two lines</p>\n        <figure",
  );
  expect(changedLines(POST, moved.html)).toEqual([]);
});

it("restoring an earlier document restores its bytes", () => {
  const projection = project(POST);
  const edited = reprojectPost(projection, projection.markdown.replace("on two lines", "edited"));

  const restored = reprojectPost(edited, projection.markdown);

  expect(edited.html).not.toBe(POST);
  expect(restored.html).toBe(POST);
});

it("a new block is written on its own line at the post's indentation, without another block's attributes", () => {
  const projection = project(POST);

  const added = reprojectPost(projection, `${projection.markdown}\n* one\n* two\n\n## More\n`);

  expect(changedLines(POST, added.html)).toEqual([
    "        <ul>",
    "            <li>one</li>",
    "            <li>two</li>",
    "        </ul>",
    "        <h2>More</h2>",
  ]);
});

it("a document with a component is rejected before any HTML is produced", () => {
  const projection = project(POST);

  const save = () => reprojectPost(projection, `${projection.markdown}\n<Chart />\n`);

  expect(save).toThrow(UnsupportedMarkdownError);
  expect(save).toThrow("unsupported Markdown node `mdxJsxFlowElement`");
});
