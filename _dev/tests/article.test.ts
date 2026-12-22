// Invariant: splitting a post around its article's blocks never changes or loses a byte of the source.

import { expect, it } from "vitest";
import { parseArticle } from "../src/article";
import { renderArticle } from "../src/article";
import { sitePosts } from "./site-posts";

it("every post of the site splits into blocks and joins back byte for byte", () => {
  const posts = sitePosts();

  const rejoined = posts.map(({ html }) => {
    const article = parseArticle(html);
    return article === null ? null : renderArticle(article);
  });

  expect(posts.length).toBeGreaterThan(0);
  expect(rejoined).toEqual(posts.map(({ html }) => html));
});

it("text and comments between blocks travel in the lead of the block that follows them", () => {
  const html = "<article>\n  <!-- note -->\n  <p>one</p> stray <p>two</p>\n</article>";

  const article = parseArticle(html);

  expect(article?.blocks).toEqual([
    { html: "<p>one</p>", lead: "\n  <!-- note -->\n  " },
    { html: "<p>two</p>", lead: " stray " },
  ]);
});

it("a page without exactly one article is not a post", () => {
  expect(parseArticle("<main><p>home</p></main>")).toBeNull();
  expect(parseArticle("<article><p>a</p></article><article><p>b</p></article>")).toBeNull();
});

it("an article that is never closed is rejected, because its end in the source is unknown", () => {
  expect(() => parseArticle("<body><article><p>one</p></body>")).toThrow(
    "<article> must have an opening and a closing tag in the source",
  );
});
