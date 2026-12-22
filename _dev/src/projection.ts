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
import { commonEnds } from "./common-ends";
import { blockKind } from "./root-tag";
import { parseRootTag } from "./root-tag";
import { withRootAttributes } from "./root-tag";

/** A post's HTML together with the Markdown document that stands for its article, block for block. */
export type Projection = Readonly<{
  article: Article;
  /** The blocks of every Markdown document this post had in this session, so undo and redo restore exact bytes. */
  documents: ReadonlyMap<string, readonly ArticleBlock[]>;
  html: string;
  markdown: string;
  /** The HTML of every opaque inline piece met in this session, by piece id. */
  pieces: ReadonlyMap<string, string>;
  texts: readonly string[];
}>;

// The sidecar keeps 100 undo steps per file; a few more documents cover redo after the oldest undo.
const DOCUMENTS_LIMIT = 128;
const OPAQUE_TAG = "HtmlBlock";

/** Returns the post's projection, or null when the page does not have exactly one article. */
export function projectPost(html: string): Projection | null {
  const article = parseArticle(html);
  if (article === null) {
    return null;
  }
  const converted = article.blocks.map((block) => markdownOfBlock(block.html));
  const texts = converted.map(
    (block, index) => block?.markdown ?? opaqueText(article.blocks[index]?.html ?? ""),
  );
  const markdown = texts.map((text) => `${text}\n`).join("\n");
  const parsed = blockTexts(markdown);
  const splitsAsWritten =
    parsed.length === texts.length && parsed.every((text, index) => text === texts[index]);
  if (!splitsAsWritten) {
    throw new Error(
      `the post's ${texts.length} blocks read back as ${parsed.length} Markdown blocks; wrap the block that merges with its neighbour in a <div>`,
    );
  }
  return {
    article,
    documents: new Map([[markdown, article.blocks]]),
    html,
    markdown,
    pieces: new Map(converted.flatMap((block) => [...(block?.pieces ?? [])])),
    texts,
  };
}

/** Returns the projection of the post after the editor replaced its Markdown document with `markdown`. */
export function reprojectPost(previous: Projection, markdown: string): Projection {
  const texts = blockTexts(markdown);
  const blocks = previous.documents.get(markdown) ?? editedBlocks(previous, texts);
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
  const documents = new Map([...previous.documents, [markdown, blocks]]);
  const oldest = documents.keys().next().value;
  if (documents.size > DOCUMENTS_LIMIT && oldest !== undefined) {
    documents.delete(oldest);
  }
  return { article, documents, html, markdown, pieces: previous.pieces, texts };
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

/**
 * Returns, for each new block text, the index of the old block it keeps, or undefined for a changed or new block.
 * One save changes one stretch of the document, so equal blocks are matched from both ends first. This keeps two
 * blocks with the same text, such as two headings named "Results", apart by position.
 */
export function keptBlocks(
  oldTexts: readonly string[],
  newTexts: readonly string[],
): (number | undefined)[] {
  const { prefix, suffix } = commonEnds(oldTexts, newTexts);
  const waiting = new Map<string, number[]>();
  for (let index = prefix; index < oldTexts.length - suffix; index += 1) {
    const text = oldTexts[index] ?? "";
    waiting.set(text, [...(waiting.get(text) ?? []), index]);
  }
  const shift = oldTexts.length - newTexts.length;
  return newTexts.map((text, index) => {
    if (index < prefix) {
      return index;
    }
    return index >= newTexts.length - suffix ? index + shift : waiting.get(text)?.shift();
  });
}

// A changed block continues the first old block of its kind that no new block kept: it takes that block's
// lead and root attributes, so an edited heading keeps its id.
function editedBlocks(previous: Projection, texts: readonly string[]): ArticleBlock[] {
  const kept = keptBlocks(previous.texts, texts);
  const keptIndexes = new Set(kept);
  const replaceable = previous.article.blocks.filter((_block, index) => !keptIndexes.has(index));
  const indent = articleIndent(previous.article);
  return texts.map((text, index): ArticleBlock => {
    const keptBlock = previous.article.blocks[kept[index] ?? -1];
    if (keptBlock !== undefined) {
      return keptBlock;
    }
    const html = htmlOfMarkdown(text, { indent, pieces: previous.pieces });
    const kind = blockKind(html);
    const replacedIndex = replaceable.findIndex((block) => blockKind(block.html) === kind);
    const [replaced] = replacedIndex === -1 ? [] : replaceable.splice(replacedIndex, 1);
    if (replaced === undefined) {
      return { html, lead: `\n${indent}` };
    }
    return {
      html: withRootAttributes(html, parseRootTag(replaced.html).attributes),
      lead: replaced.lead,
    };
  });
}

// A block with no Markdown form is shown to the editor as one self-closing element named by its content.
function opaqueText(html: string): string {
  const id = createHash("sha1").update(html).digest("hex");
  return `<${OPAQUE_TAG} id="${id}" />`;
}
