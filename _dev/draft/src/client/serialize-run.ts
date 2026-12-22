import type { JSONContent } from "@tiptap/core";
import type { Mark, Node as PMNode } from "@tiptap/pm/model";
import type { ListItem, PhrasingContent } from "mdast";
import { LINE_BREAK, type MarkdownStyle, straighten, stringifyBlock } from "../shared/markdown";
import type { ListAttrs } from "./lists";

export interface Original {
  fingerprint: string;
  gapBefore: string;
  previousId: string | null;
  source: string;
}

export function fingerprint(node: PMNode): string {
  const json = node.toJSON() as JSONContent;
  const { id: _id, ...attrs } = json.attrs ?? {};
  return JSON.stringify({ ...json, attrs });
}

export function serializeBlock(node: PMNode, style: MarkdownStyle): string {
  switch (node.type.name) {
    case "paragraph":
      return stringifyBlock({ children: inlineToMdast(node, style), type: "paragraph" }, style);
    case "heading":
      return stringifyBlock(
        {
          children: inlineToMdast(node, style),
          depth: node.attrs.level,
          type: "heading",
        },
        style,
      );
    case "codeBlock":
      return stringifyBlock(
        {
          lang: node.attrs.language || null,
          meta: node.attrs.meta || null,
          type: "code",
          value: node.textContent,
        },
        style,
      );
    case "list":
      return serializeList(node, style);
    case "spacer":
      return node.attrs.raw || LINE_BREAK;
    default:
      return node.attrs.raw;
  }
}

function serializeList(list: PMNode, style: MarkdownStyle): string {
  const attrs = list.attrs as ListAttrs;
  const children: ListItem[] = [];
  list.forEach((item) => {
    if (item.content.size > 0) {
      children.push({
        children: [{ children: inlineToMdast(item, style), type: "paragraph" }],
        spread: attrs.spread,
        type: "listItem",
      });
    }
  });
  return stringifyBlock(
    {
      children,
      ordered: attrs.ordered,
      spread: attrs.spread,
      start: attrs.ordered ? attrs.start : null,
      type: "list",
    },
    style,
    attrs.ordered
      ? { bulletOrdered: attrs.marker, incrementListMarker: attrs.increment }
      : { bullet: attrs.marker },
  );
}

function hasInline(node: PMNode): boolean {
  let found = false;
  node.descendants((child) => {
    found ||= child.isInline;
    return !found;
  });
  return found;
}

const MARK_ORDER = ["link", "jsx", "bold", "italic"];

function inlineToMdast(block: PMNode, style: MarkdownStyle): PhrasingContent[] {
  const root: PhrasingContent[] = [];
  const stack: { mark: Mark; children: PhrasingContent[] }[] = [];

  block.forEach((child) => {
    const marks = child.marks
      .filter((mark) => mark.type.name !== "code")
      .sort((a, b) => MARK_ORDER.indexOf(a.type.name) - MARK_ORDER.indexOf(b.type.name));

    stack.length = sharedDepth(stack, marks);

    for (const mark of marks.slice(stack.length)) {
      const container = markToMdast(mark);
      (stack.at(-1)?.children ?? root).push(container);
      stack.push({
        children: (container as { children: PhrasingContent[] }).children,
        mark,
      });
    }

    (stack.at(-1)?.children ?? root).push(leafToMdast(child, style));
  });

  const children = hoistWhitespace(root);
  trimEdges(children);
  return children.filter((child) => child.type !== "text" || child.value !== "");
}

function sharedDepth(stack: { mark: Mark }[], marks: Mark[]): number {
  let depth = 0;
  while (
    depth < stack.length &&
    depth < marks.length &&
    stack[depth]?.mark.eq(marks[depth] as Mark)
  ) {
    depth++;
  }
  return depth;
}

function leafToMdast(child: PMNode, style: MarkdownStyle): PhrasingContent {
  if (!child.isText) {
    return { type: "raw", value: child.attrs.raw ?? "" };
  }
  if (child.marks.some((mark) => mark.type.name === "code")) {
    return { type: "inlineCode", value: child.text ?? "" };
  }
  return {
    type: "text",
    value: straighten(child.text ?? "", style.smartypants),
  };
}

function trimEdges(children: PhrasingContent[]): {
  lead: string;
  trail: string;
} {
  const first = children[0];
  const last = children.at(-1);
  let lead = "";
  let trail = "";
  if (first?.type === "text") {
    lead = /^\s+/.exec(first.value)?.[0] ?? "";
    first.value = first.value.slice(lead.length);
  }
  if (last?.type === "text") {
    trail = /\s+$/.exec(last.value)?.[0] ?? "";
    last.value = last.value.slice(0, last.value.length - trail.length);
  }
  return { lead, trail };
}

function hoistWhitespace(nodes: PhrasingContent[]): PhrasingContent[] {
  return nodes.flatMap((node): PhrasingContent[] => {
    if (!("children" in node)) {
      return [node];
    }
    node.children = hoistWhitespace(node.children as PhrasingContent[]) as never;
    if (node.type !== "strong" && node.type !== "emphasis") {
      return [node];
    }

    const { lead, trail } = trimEdges(node.children as PhrasingContent[]);
    node.children = node.children.filter((child) => child.type !== "text" || child.value !== "");

    return [
      ...(lead ? [{ type: "text" as const, value: lead }] : []),
      ...(node.children.length ? [node] : []),
      ...(trail ? [{ type: "text" as const, value: trail }] : []),
    ];
  });
}

function markToMdast(mark: Mark): PhrasingContent {
  switch (mark.type.name) {
    case "bold":
      return { children: [], type: "strong" };
    case "italic":
      return { children: [], type: "emphasis" };
    case "link":
      return {
        children: [],
        title: mark.attrs.title || null,
        type: "link",
        url: mark.attrs.href,
      };
    default:
      return {
        children: [],
        close: mark.attrs.close,
        open: mark.attrs.open,
        type: "jsxWrap",
      };
  }
}

export function writtenBlocks(doc: PMNode): { node: PMNode; offset: number }[] {
  const children: { node: PMNode; offset: number }[] = [];
  doc.forEach((node, offset) => children.push({ node, offset }));
  return children.filter(
    ({ node }, index) =>
      (node.isAtom || hasInline(node)) && (!isAutoSpacer(node) || keepsAutoSpacer(children, index)),
  );
}

function isAutoSpacer(node: PMNode): boolean {
  return node.type.name === "spacer" && !node.attrs.id && node.attrs.auto;
}

function isFilledParagraph(entry: { node: PMNode } | undefined): boolean {
  return entry?.node.type.name === "paragraph" && entry.node.content.size > 0;
}

function keepsAutoSpacer(children: { node: PMNode }[], index: number): boolean {
  if (children[index - 1]?.node.type.name === "spacer") {
    return false;
  }
  let next = index + 1;
  while (children[next]?.node.type.name === "spacer") {
    next++;
  }
  return isFilledParagraph(children[index - 1]) && isFilledParagraph(children[next]);
}

export function serializeRun(
  doc: PMNode,
  originals: Map<string, Original>,
  style: MarkdownStyle,
): string {
  const parts: string[] = [];
  const used = new Set<string>();
  let previousId: string | null = null;

  for (const { node } of writtenBlocks(doc)) {
    const id: string | null = node.attrs.id ?? null;
    const original = id && !used.has(id) ? originals.get(id) : undefined;
    if (id) {
      used.add(id);
    }

    const text =
      original && original.fingerprint === fingerprint(node)
        ? original.source
        : serializeBlock(node, style);
    parts.push(parts.length ? gapBefore(original, previousId) + text : text);
    previousId = id;
  }

  return parts.join("");
}

function gapBefore(original: Original | undefined, previousId: string | null): string {
  return original?.previousId === previousId ? original.gapBefore : "\n\n";
}
