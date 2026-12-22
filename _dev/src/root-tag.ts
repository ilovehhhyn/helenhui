// Reads and replaces the attributes of an HTML block's root tag as source text, so an edited block keeps its id and class.

import { fromHtml } from "hast-util-from-html";

/** A block split at its root tag: the tag name, the attribute text after the name, and the source after the opening tag. */
export type RootTag = Readonly<{ attributes: string; name: string; rest: string }>;

const HEADING_NAME = /^h[1-6]$/;
const HEADING_KIND = "heading";

/** Splits a block that starts with an element's opening tag. */
export function parseRootTag(html: string): RootTag {
  const [root] = fromHtml(html, { fragment: true, verbose: true }).children;
  const openingEnd = root?.type === "element" ? root.data?.position.opening?.end.offset : undefined;
  if (root?.type !== "element" || openingEnd === undefined) {
    throw new Error("a block must start with the opening tag of an element");
  }
  const nameEnd = "<".length + root.tagName.length;
  return {
    attributes: html.slice(nameEnd, openingEnd - ">".length),
    name: root.tagName,
    rest: html.slice(openingEnd),
  };
}

/** Returns the block with its root tag's attributes replaced by `attributes`. */
export function withRootAttributes(html: string, attributes: string): string {
  const { name, rest } = parseRootTag(html);
  return `<${name}${attributes}>${rest}`;
}

/** Returns the kind that an edited block shares with the block it replaces: its tag, with every heading level as one kind. */
export function blockKind(html: string): string {
  const { name } = parseRootTag(html);
  return HEADING_NAME.test(name) ? HEADING_KIND : name;
}
