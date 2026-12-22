// Invariant: saving the editor's Markdown changes only the blocks whose text changed; every other byte of the post stays.

import { expect, it } from "vitest";
import { UnsupportedMarkdownError } from "../src/block-markdown";
import { projectPost } from "../src/projection";
import type { Projection } from "../src/projection";
import { reprojectPost } from "../src/projection";
import { sitePosts } from "./site-posts";

// Witness: the byline (a class), the second paragraph (inner line break, entity) and the comment are
// all things a Markdown round trip would rewrite.
const POST = [
  "<html><body>",
  '    <article class="research-article">',
  "        <h1>title</h1>",
  '        <p class="author-byline">By <a href="index.html" rel="author">Helen</a></p>',
  "        <p>first paragraph</p>",
  "",
  "        <!-- keep -->",
  "        <p>second&nbsp;paragraph",
  "           on two lines</p>",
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

it("a block without a Markdown form is shown as one opaque element", () => {
  const { texts } = project(POST);

  expect(texts[0]).toBe("# title");
  expect(texts[1]).toMatch(/^<HtmlBlock id="[0-9a-f]{40}" \/>$/);
  expect(texts[2]).toBe("first paragraph");
});

it("editing one paragraph rewrites only that paragraph's line", () => {
  const projection = project(POST);

  const edited = reprojectPost(projection, projection.markdown.replace("first", "**new** first"));

  expect(changedLines(POST, edited.html)).toEqual([
    "        <p><strong>new</strong> first paragraph</p>",
  ]);
  expect(edited.html.split("\n")).toHaveLength(POST.split("\n").length);
});

it("moving a block carries its exact bytes and the comment in front of it", () => {
  const projection = project(POST);
  const [title, byline, first, second] = projection.texts;

  const moved = reprojectPost(projection, `${title}\n\n${second}\n\n${byline}\n\n${first}\n`);

  expect(moved.html).toContain(
    "<h1>title</h1>\n\n        <!-- keep -->\n        <p>second&nbsp;paragraph\n           on two lines</p>\n        <p class=",
  );
  expect(changedLines(POST, moved.html)).toEqual([]);
});

it("removing a block removes its lead and nothing else", () => {
  const projection = project(POST);
  const [title, byline, , second] = projection.texts;

  const removed = reprojectPost(projection, `${title}\n\n${byline}\n\n${second}\n`);

  expect(removed.html).toBe(POST.replace("\n        <p>first paragraph</p>", ""));
});

it("restoring a block's earlier text restores its earlier bytes", () => {
  const projection = project(POST);
  const edited = reprojectPost(projection, projection.markdown.replace("on two lines", "edited"));

  const restored = reprojectPost(edited, projection.markdown);

  expect(edited.html).not.toBe(POST);
  expect(restored.html).toBe(POST);
});

it("a new block is written on its own line at the post's indentation", () => {
  const projection = project(POST);

  const added = reprojectPost(projection, `${projection.markdown}\n* one\n* two\n`);

  expect(changedLines(POST, added.html)).toEqual([
    "        <ul>",
    "            <li>one</li>",
    "            <li>two</li>",
    "        </ul>",
  ]);
});

it("a document with a component is rejected before any HTML is produced", () => {
  const projection = project(POST);

  const save = () => reprojectPost(projection, `${projection.markdown}\n<Chart />\n`);

  expect(save).toThrow(UnsupportedMarkdownError);
  expect(save).toThrow("unsupported Markdown node `mdxJsxFlowElement`");
});
