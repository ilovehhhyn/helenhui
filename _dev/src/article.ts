// Splits a post's HTML source around the direct children of its single <article>, without changing a byte.

import type { Element } from "hast";
import type { Nodes } from "hast";
import { fromHtml } from "hast-util-from-html";

/** One direct child element of the article, with the source text between it and the block before it. */
export type ArticleBlock = Readonly<{ html: string; lead: string }>;

/** A post split so that `before`, every block's `lead` and `html`, `tail` and `after` join back into the source. */
export type Article = Readonly<{
  after: string;
  before: string;
  blocks: readonly ArticleBlock[];
  tail: string;
}>;

const ARTICLE_TAG = "article";

/** Returns the split post, or null when the page does not have exactly one article. */
export function parseArticle(source: string): Article | null {
  const articles = elementsNamed(fromHtml(source, { verbose: true }), ARTICLE_TAG);
  const [article, ...others] = articles;
  if (article === undefined || others.length > 0) {
    return null;
  }
  const innerStart = article.data?.position.opening?.end.offset;
  const innerEnd = article.data?.position.closing?.start.offset;
  if (innerStart === undefined || innerEnd === undefined) {
    throw new Error("<article> must have an opening and a closing tag in the source");
  }
  const blocks: ArticleBlock[] = [];
  let cursor = innerStart;
  for (const child of article.children) {
    if (child.type !== "element") {
      continue;
    }
    const start = child.position?.start.offset;
    const end = child.position?.end.offset;
    if (start === undefined || end === undefined || start < cursor || end > innerEnd) {
      throw new Error(
        `<${child.tagName}> inside <article> must be written in the source, in order and closed before </article>`,
      );
    }
    blocks.push({ html: source.slice(start, end), lead: source.slice(cursor, start) });
    cursor = end;
  }
  return {
    after: source.slice(innerEnd),
    before: source.slice(0, innerStart),
    blocks,
    tail: source.slice(cursor, innerEnd),
  };
}

/** Joins a split post back into HTML source. */
export function renderArticle({ after, before, blocks, tail }: Article): string {
  return [before, ...blocks.map((block) => block.lead + block.html), tail, after].join("");
}

/** Returns the whitespace that indents the article's first block on its line. */
export function articleIndent(article: Article): string {
  const lead = article.blocks[0]?.lead ?? "";
  const indent = lead.slice(lead.lastIndexOf("\n") + 1);
  return indent.trim() === "" ? indent : "";
}

function elementsNamed(node: Nodes, tagName: string): Element[] {
  const self = node.type === "element" && node.tagName === tagName ? [node] : [];
  const children = "children" in node ? node.children : [];
  return [...self, ...children.flatMap((child) => elementsNamed(child, tagName))];
}
