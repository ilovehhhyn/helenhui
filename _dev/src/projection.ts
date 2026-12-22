// Presents a post's article as the Markdown document the editor reads, and maps an edited document back to HTML.

import { createHash } from "node:crypto";
import { parseMdx } from "../draft/src/shared/markdown";
import type { Article } from "./article";
import type { ArticleBlock } from "./article";
import { articleIndent } from "./article";
import { parseArticle } from "./article";
import { renderArticle } from "./article";
import { htmlOfMarkdown } from "./block-markdown";
import { markdownOfBlock } from "./block-markdown";

/** A post's HTML together with the Markdown document that stands for its article, block for block. */
export type Projection = Readonly<{
  article: Article;
  html: string;
  /** The HTML of every Markdown block text met so far, so an unchanged or restored block keeps its bytes. */
  known: ReadonlyMap<string, ArticleBlock>;
  markdown: string;
  texts: readonly string[];
}>;

// Above this many remembered block texts, only the blocks of the current post are kept.
const KNOWN_BLOCKS_LIMIT = 4096;
const OPAQUE_TAG = "HtmlBlock";

/** Returns the post's projection, or null when the page does not have exactly one article. */
export function projectPost(html: string): Projection | null {
  const article = parseArticle(html);
  if (article === null) {
    return null;
  }
  const texts = article.blocks.map((block) => markdownOfBlock(block.html) ?? opaqueText(block.html));
  const markdown = texts.map((text) => `${text}\n`).join("\n");
  const parsed = blockTexts(markdown);
  const splitsAsWritten =
    parsed.length === texts.length && parsed.every((text, index) => text === texts[index]);
  if (!splitsAsWritten) {
    throw new Error(
      `the post's ${texts.length} blocks read back as ${parsed.length} Markdown blocks; wrap the block that merges with its neighbour in an element with a class`,
    );
  }
  return { article, html, known: remember(new Map(), texts, article.blocks), markdown, texts };
}

/** Returns the projection of the post after the editor replaced its Markdown document with `markdown`. */
export function reprojectPost(previous: Projection, markdown: string): Projection {
  const texts = blockTexts(markdown);
  const waiting = new Map<string, number[]>();
  previous.texts.forEach((text, index) => {
    waiting.set(text, [...(waiting.get(text) ?? []), index]);
  });
  const reusedIndexes = texts.map((text) => waiting.get(text)?.shift());
  const reused = new Set(reusedIndexes);
  const indent = articleIndent(previous.article);
  const blocks = texts.map((text, index): ArticleBlock => {
    const reusedIndex = reusedIndexes[index];
    const kept =
      reusedIndex === undefined ? previous.known.get(text) : previous.article.blocks[reusedIndex];
    if (kept !== undefined) {
      return kept;
    }
    const replaced = reused.has(index) ? undefined : previous.article.blocks[index];
    return { html: htmlOfMarkdown(text, indent), lead: replaced?.lead ?? `\n${indent}` };
  });
  const html = renderArticle({ ...previous.article, blocks });
  const article = parseArticle(html);
  const splitsAsRendered =
    article !== null &&
    article.blocks.length === blocks.length &&
    article.blocks.every((block, index) => block.html === blocks[index]?.html);
  if (!splitsAsRendered) {
    throw new Error(
      "the edited post must split into the blocks that were rendered; the edit was not saved",
    );
  }
  return { article, html, known: remember(previous.known, texts, blocks), markdown, texts };
}

/** Returns the source text of each top-level block of a Markdown document. */
export function blockTexts(markdown: string): string[] {
  return parseMdx(markdown).children.map((node) => {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) {
      throw new Error(`Markdown node \`${node.type}\` must carry its source position`);
    }
    return markdown.slice(start, end);
  });
}

// A block with no Markdown form is shown to the editor as one self-closing element named by its content.
function opaqueText(html: string): string {
  const id = createHash("sha1").update(html).digest("hex");
  return `<${OPAQUE_TAG} id="${id}" />`;
}

function remember(
  known: ReadonlyMap<string, ArticleBlock>,
  texts: readonly string[],
  blocks: readonly ArticleBlock[],
): ReadonlyMap<string, ArticleBlock> {
  const current = texts.flatMap((text, index): [string, ArticleBlock][] => {
    const block = blocks[index];
    return block === undefined ? [] : [[text, block]];
  });
  const next = new Map([...known, ...current]);
  return next.size > KNOWN_BLOCKS_LIMIT ? new Map(current) : next;
}
