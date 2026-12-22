// Invariant: a served post differs from its source only by the wrappers and samples the editor's client needs.

import { expect, it } from "vitest";
import { hashSource } from "../draft/src/shared/hash";
import { sourceBlocks } from "../draft/src/shared/wrapper";
import { parseArticle } from "../src/article";
import { projectPost } from "../src/projection";
import { htmlLineOfBlock } from "../src/tag-post";
import { tagPost } from "../src/tag-post";
import { sitePosts } from "./site-posts";

const WRAPPER_OPEN = /<div data-draft-file="[^"]*" data-draft-start="\d+" data-draft-end="\d+" data-draft-type="\w+" data-draft-v="\w+" data-post-block="\w+" style="display:contents">/g;
const SAMPLES = /<div data-draft-samples hidden>.*?<\/pre><\/div>/;

function tagged(file: string, html: string) {
  const projection = projectPost(html);
  const article = parseArticle(html);
  if (projection === null || article === null) {
    throw new Error(`${file} must contain exactly one article`);
  }
  const fields = sourceBlocks(projection.markdown, file, hashSource(projection.markdown));
  return { article, fields, served: tagPost(article, fields) };
}

it("every post of the site is served with one wrapper per block around unchanged source", () => {
  const posts = sitePosts();

  for (const { file, html } of posts) {
    const { article, served } = tagged(file, html);
    const wrapperCount = served.match(WRAPPER_OPEN)?.length ?? 0;
    const unwrapped = article.blocks.reduce(
      // A function replacement, because a string one would read `$$` in the posts' math as an escape.
      (text, block) => text.replace(`${block.html}</div>`, () => block.html),
      served.replace(WRAPPER_OPEN, "").replace(SAMPLES, ""),
    );

    expect(wrapperCount, file).toBe(article.blocks.length);
    expect(unwrapped, file).toBe(html);
  }
  expect(posts.length).toBeGreaterThan(0);
});

it("a block is tagged with the type the editor uses to decide whether it is editable", () => {
  const html = '<article>\n<h1>t</h1>\n<figure><img src="a.png" alt=""></figure>\n<p>text</p>\n</article>';

  const { fields } = tagged("post.html", html);

  expect(fields.map((field) => field.type)).toEqual(["heading", "block", "paragraph"]);
});

it("a post whose Markdown has a different number of blocks is not served tagged", () => {
  const { article, fields } = tagged("post.html", "<article><p>one</p><p>two</p></article>");

  expect(() => tagPost(article, fields.slice(1))).toThrow(
    "the post has 2 blocks but its Markdown has 1; reload the page",
  );
});

it("a Markdown offset maps to the HTML line where its block starts", () => {
  const html = "<html>\n<article>\n<h1>t</h1>\n\n<p>one\ntwo</p>\n<p>three</p>\n</article>";

  const { article, fields } = tagged("post.html", html);
  const lines = fields.map((field) => htmlLineOfBlock(article, fields, field.start));

  expect(lines).toEqual([3, 5, 7]);
});
