// Converts one HTML block to the editor's Markdown and back, and reports a block that the conversion would change.

import type { Element as HastElement } from "hast";
import { fromHtml } from "hast-util-from-html";
import { minifyWhitespace } from "hast-util-minify-whitespace";
import { toHtml } from "hast-util-to-html";
import { toMdast } from "hast-util-to-mdast";
import type { Nodes } from "mdast";
import { toHast } from "mdast-util-to-hast";
import { LINE_BREAK } from "../draft/src/shared/markdown";
import type { MarkdownStyle } from "../draft/src/shared/markdown";
import { parseMdx } from "../draft/src/shared/markdown";
import { stringifyBlock } from "../draft/src/shared/markdown";

/** Raised when edited Markdown holds something a plain HTML post cannot store. */
export class UnsupportedMarkdownError extends Error {
  override readonly name = "UnsupportedMarkdownError";
}

const STYLE: MarkdownStyle = { emphasis: "*", smartypants: false, spacers: false, strong: "*" };
// One level of the posts' hand-written indentation, used for the lines inside a list or a quote.
const NESTED_INDENT = "    ";
const LINE_BREAK_TAG = "br";
const SUPPORTED_NODE_TYPES: ReadonlySet<string> = new Set([
  "blockquote",
  "break",
  "code",
  "emphasis",
  "heading",
  "image",
  "inlineCode",
  "link",
  "list",
  "listItem",
  "paragraph",
  "strong",
  "text",
  "thematicBreak",
]);

/** Returns the block as Markdown, or null when Markdown cannot reproduce the block's elements and attributes. */
export function markdownOfBlock(html: string): string | null {
  try {
    const markdown = convertBlock(html);
    return canonicalHtml(htmlOfMarkdown(markdown, "")) === canonicalHtml(html) ? markdown : null;
  } catch (error) {
    // Policy: a block that any conversion step rejects has no Markdown form. The caller keeps its bytes.
    if (error instanceof Error) {
      return null;
    }
    throw error;
  }
}

/** Renders exactly one Markdown block as HTML, indenting every line after the first by `indent`. */
export function htmlOfMarkdown(markdown: string, indent: string): string {
  const root = parseMdx(markdown);
  const [block, ...others] = root.children;
  if (block === undefined || others.length > 0) {
    throw new UnsupportedMarkdownError(
      `a saved block must be exactly one Markdown block, found ${root.children.length}`,
    );
  }
  requireSupported(block);
  const html = toHtml(
    toHast(root, { handlers: { mdxJsxFlowElement: lineBreak, mdxJsxTextElement: lineBreak } }),
  ).trim();
  return html.includes("<pre") ? html : indentLines(html, indent);
}

function convertBlock(html: string): string {
  const tree = toMdast(fromHtml(html, { fragment: true }));
  const [block, ...others] = tree.type === "root" ? tree.children : [];
  if (block === undefined || others.length > 0) {
    throw new UnsupportedMarkdownError("an HTML block must convert to exactly one Markdown block");
  }
  return stringifyBlock(withEditorLineBreaks(block), STYLE);
}

// The editor's client reads a hard line break only in its inline `<br />` form.
function withEditorLineBreaks<Node extends Nodes>(node: Node): Node {
  if (!("children" in node)) {
    return node;
  }
  const children = node.children.map((child) =>
    child.type === "break" ? { type: "raw", value: LINE_BREAK } : withEditorLineBreaks(child),
  );
  return { ...node, children };
}

function requireSupported(node: Nodes): void {
  const isLineBreak =
    (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") &&
    node.name === LINE_BREAK_TAG &&
    node.attributes.length === 0 &&
    node.children.length === 0;
  if (isLineBreak) {
    return;
  }
  if (!SUPPORTED_NODE_TYPES.has(node.type)) {
    throw new UnsupportedMarkdownError(
      `unsupported Markdown node \`${node.type}\`; a post is plain HTML, so write text, links, lists, quotes and code only`,
    );
  }
  if ("children" in node) {
    node.children.forEach(requireSupported);
  }
}

function lineBreak(): HastElement {
  return { children: [], properties: {}, tagName: LINE_BREAK_TAG, type: "element" };
}

function canonicalHtml(html: string): string {
  const tree = fromHtml(html, { fragment: true });
  minifyWhitespace(tree);
  return toHtml(tree);
}

function indentLines(html: string, indent: string): string {
  const lines = html.split("\n");
  const lastIndex = lines.length - 1;
  return lines
    .map((line, index) => {
      if (index === 0) {
        return line;
      }
      return index === lastIndex ? indent + line : indent + NESTED_INDENT + line;
    })
    .join("\n");
}

