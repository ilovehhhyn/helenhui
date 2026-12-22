// Wraps each block of a served post in an element that carries its Markdown range, as the editor's client expects.

import { hashSource } from "../draft/src/shared/hash";
import type { WrapperFields } from "../draft/src/shared/wrapper";
import { SAMPLES } from "../draft/src/shared/wrapper";
import { wrapperAttributes } from "../draft/src/shared/wrapper";
import type { Article } from "./article";
import { renderArticle } from "./article";
import { BLOCK_KEY } from "./served-blocks";

// The client copies list and code styles from these hidden samples when the post has neither.
const SAMPLES_HTML = `<div ${SAMPLES} hidden><ol><li>Item</li></ol><ul><li>Item</li></ul><pre><code>code</code></pre></div>`;

/** Returns the post's HTML with block `index` wrapped and tagged by `fields[index]`. */
export function tagPost(article: Article, fields: readonly WrapperFields[]): string {
  if (fields.length !== article.blocks.length) {
    throw new Error(
      `the post has ${article.blocks.length} blocks but its Markdown has ${fields.length}; reload the page`,
    );
  }
  const blocks = fields.map((field, index) => {
    const attributes = wrapperAttributes(field)
      .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
      .join(" ");
    const { html, lead } = article.blocks[index] ?? { html: "", lead: "" };
    const key = `${BLOCK_KEY}="${hashSource(html)}"`;
    return { html: `<div ${attributes} ${key} style="display:contents">${html}</div>`, lead };
  });
  return renderArticle({ ...article, blocks, tail: SAMPLES_HTML + article.tail });
}

/** Returns the 1-based line of the HTML source where the block that starts at `markdownOffset` begins. */
export function htmlLineOfBlock(
  article: Article,
  fields: readonly WrapperFields[],
  markdownOffset: number,
): number {
  const index = fields.findLastIndex((field) => field.start <= markdownOffset);
  const preceding = article.blocks.slice(0, Math.max(index, 0));
  const lead = article.blocks[Math.max(index, 0)]?.lead ?? "";
  const sourceBefore = renderArticle({ after: "", before: article.before, blocks: preceding, tail: lead });
  return sourceBefore.split("\n").length;
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
}
