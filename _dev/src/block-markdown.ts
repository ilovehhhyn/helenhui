// Converts one HTML block to the editor's Markdown and back, and reports a block that the conversion would change.

import { createHash } from "node:crypto";
import type { Element as HastElement } from "hast";
import type { ElementContent as HastElementContent } from "hast";
import { fromHtml } from "hast-util-from-html";
import { minifyWhitespace } from "hast-util-minify-whitespace";
import { phrasing } from "hast-util-phrasing";
import { toHtml } from "hast-util-to-html";
import { toMdast } from "hast-util-to-mdast";
import type { Nodes } from "mdast";
import type { MdxJsxFlowElement } from "mdast-util-mdx-jsx";
import type { MdxJsxTextElement } from "mdast-util-mdx-jsx";
import { toHast } from "mdast-util-to-hast";
import { LINE_BREAK } from "../draft/src/shared/markdown";
import type { MarkdownStyle } from "../draft/src/shared/markdown";
import { parseMdx } from "../draft/src/shared/markdown";
import { stringifyBlock } from "../draft/src/shared/markdown";
import { parseRootTag } from "./root-tag";
import { withRootAttributes } from "./root-tag";

/** Raised when edited Markdown holds something a plain HTML post cannot store. */
export class UnsupportedMarkdownError extends Error {
  override readonly name = "UnsupportedMarkdownError";
}

/** A block's Markdown, and the HTML of each inline element that the Markdown shows as an opaque piece, by piece id. */
export type BlockMarkdown = Readonly<{ markdown: string; pieces: ReadonlyMap<string, string> }>;

/** What rendering a Markdown block needs besides its text. */
export type BlockRendering = Readonly<{ indent: string; pieces: ReadonlyMap<string, string> }>;

type JsxElement = MdxJsxFlowElement | MdxJsxTextElement;

const STYLE: MarkdownStyle = { emphasis: "*", smartypants: false, spacers: false, strong: "*" };
// One level of the posts' hand-written indentation, used for the lines inside a list or a quote.
const NESTED_INDENT = "    ";
const LINE_BREAK_TAG = "br";
// An inline element that Markdown cannot express, such as a math span, is one self-closing element named by its content.
const PIECE_TAG = "HtmlInline";
// While converting, a piece is a <span> with text: the HTML-to-Markdown step keeps the spaces around
// an inline element only when it knows the tag as inline and the element is not empty.
const PIECE_MARKER_TAG = "span";
const NO_ATTRIBUTES: ReadonlySet<string> = new Set();
// The elements Markdown expresses, each with the attributes Markdown keeps. Names are hast property names.
const MARKDOWN_ELEMENTS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["a", new Set(["href", "title"])],
  ["blockquote", NO_ATTRIBUTES],
  ["br", NO_ATTRIBUTES],
  ["code", new Set(["className"])],
  ["em", NO_ATTRIBUTES],
  ["h1", NO_ATTRIBUTES],
  ["h2", NO_ATTRIBUTES],
  ["h3", NO_ATTRIBUTES],
  ["h4", NO_ATTRIBUTES],
  ["h5", NO_ATTRIBUTES],
  ["h6", NO_ATTRIBUTES],
  ["hr", NO_ATTRIBUTES],
  ["img", new Set(["alt", "src", "title"])],
  ["li", NO_ATTRIBUTES],
  ["ol", new Set(["start"])],
  ["p", NO_ATTRIBUTES],
  ["pre", NO_ATTRIBUTES],
  ["strong", NO_ATTRIBUTES],
  ["ul", NO_ATTRIBUTES],
]);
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

/**
 * Returns the block as Markdown, or null when Markdown cannot reproduce the block.
 * The root tag's attributes are not part of the Markdown; the caller keeps them with the block.
 */
export function markdownOfBlock(html: string): BlockMarkdown | null {
  try {
    const converted = convertBlock(html);
    const rendered = htmlOfMarkdown(converted.markdown, { indent: "", pieces: converted.pieces });
    const restored = withRootAttributes(rendered, parseRootTag(html).attributes);
    return canonicalHtml(restored) === canonicalHtml(html) ? converted : null;
  } catch (error) {
    // Policy: a block that any conversion step rejects has no Markdown form. The caller keeps its bytes.
    if (error instanceof Error) {
      return null;
    }
    throw error;
  }
}

/** Renders exactly one Markdown block as HTML, indenting every line after the first by `indent`. */
export function htmlOfMarkdown(markdown: string, { indent, pieces }: BlockRendering): string {
  const root = parseMdx(markdown);
  const [block, ...others] = root.children;
  if (block === undefined || others.length > 0) {
    throw new UnsupportedMarkdownError(
      `a saved block must be exactly one Markdown block, found ${root.children.length}`,
    );
  }
  requireSupported(block, pieces);
  const renderJsx = (_state: unknown, node: JsxElement): HastElementContent =>
    node.name === LINE_BREAK_TAG
      ? { children: [], properties: {}, tagName: LINE_BREAK_TAG, type: "element" }
      : { type: "raw", value: pieces.get(pieceId(node) ?? "") ?? "" };
  const tree = toHast(root, {
    handlers: { mdxJsxFlowElement: renderJsx, mdxJsxTextElement: renderJsx },
  });
  const html = toHtml(tree, { allowDangerousHtml: true }).trim();
  return html.includes("<pre") ? html : indentLines(html, indent);
}

function convertBlock(html: string): BlockMarkdown {
  const fragment = fromHtml(html, { fragment: true });
  const [root, ...siblings] = fragment.children;
  if (root?.type !== "element" || siblings.length > 0) {
    throw new UnsupportedMarkdownError("an HTML block must be exactly one element");
  }
  const pieces = new Map<string, string>();
  const plain = { ...withPieces(root, html, pieces), properties: {} };
  const tree = toMdast(
    { children: [plain], type: "root" },
    {
      handlers: {
        [PIECE_MARKER_TAG]: (_state, node: HastElement): MdxJsxTextElement => ({
          attributes: [{ name: "id", type: "mdxJsxAttribute", value: String(node.properties.id) }],
          children: [],
          name: PIECE_TAG,
          type: "mdxJsxTextElement",
        }),
      },
    },
  );
  const [block, ...others] = tree.type === "root" ? tree.children : [];
  if (block === undefined || others.length > 0) {
    throw new UnsupportedMarkdownError("an HTML block must convert to exactly one Markdown block");
  }
  return { markdown: stringifyBlock(withEditorLineBreaks(block), STYLE), pieces };
}

// Replaces every inline descendant that Markdown cannot express with a marker, and records the marker's source HTML.
function withPieces(element: HastElement, html: string, pieces: Map<string, string>): HastElement {
  const children = element.children.map((child) => {
    if (child.type !== "element") {
      return child;
    }
    const kept = MARKDOWN_ELEMENTS.get(child.tagName);
    const isMarkdown =
      kept !== undefined && Object.keys(child.properties).every((name) => kept.has(name));
    if (isMarkdown) {
      return withPieces(child, html, pieces);
    }
    if (!phrasing(child)) {
      throw new UnsupportedMarkdownError(
        `<${child.tagName}> is not inline and has no Markdown form, so its block stays opaque`,
      );
    }
    const source = html.slice(child.position?.start.offset, child.position?.end.offset);
    const id = createHash("sha1").update(source).digest("hex");
    pieces.set(id, source);
    return {
      children: [{ type: "text" as const, value: id }],
      properties: { id },
      tagName: PIECE_MARKER_TAG,
      type: "element" as const,
    };
  });
  return { ...element, children };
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

function requireSupported(node: Nodes, pieces: ReadonlyMap<string, string>): void {
  if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") {
    requireSupportedJsx(node, pieces);
    return;
  }
  if (!SUPPORTED_NODE_TYPES.has(node.type)) {
    throw new UnsupportedMarkdownError(
      `unsupported Markdown node \`${node.type}\`; a post is plain HTML, so write text, links, lists, quotes and code only`,
    );
  }
  if ("children" in node) {
    node.children.forEach((child) => requireSupported(child, pieces));
  }
}

function requireSupportedJsx(node: JsxElement, pieces: ReadonlyMap<string, string>): void {
  const isLineBreak =
    node.name === LINE_BREAK_TAG && node.attributes.length === 0 && node.children.length === 0;
  const id = pieceId(node);
  if (isLineBreak || (id !== undefined && pieces.has(id))) {
    return;
  }
  if (id !== undefined) {
    throw new UnsupportedMarkdownError(
      `unknown inline piece \`${id}\`; an opaque inline element can be moved or deleted, but not written by hand`,
    );
  }
  throw new UnsupportedMarkdownError(
    `unsupported Markdown node \`${node.type}\`; a post is plain HTML, so write text, links, lists, quotes and code only`,
  );
}

// Returns the id of a well-formed piece element, or undefined for any other element.
function pieceId(node: JsxElement): string | undefined {
  const [attribute, ...others] = node.attributes;
  const isPiece =
    node.name === PIECE_TAG &&
    node.children.length === 0 &&
    others.length === 0 &&
    attribute?.type === "mdxJsxAttribute" &&
    attribute.name === "id";
  return isPiece && typeof attribute.value === "string" ? attribute.value : undefined;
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
