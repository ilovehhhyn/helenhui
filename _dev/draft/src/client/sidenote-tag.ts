import type { MdxJsxAttribute, MdxJsxTextElement } from "mdast-util-mdx-jsx";
import { parseMdx } from "../shared/markdown";

export interface SidenoteAttrs {
  id: string;
  note: string;
}

/** Which margin the page puts the note in; `side="left"` opts out of the right. */
export type Side = "left" | "right";

/**
 * The opening tag draft writes for a sidenote. The note is a JSON string inside an MDX
 * expression, so any text survives and the editor reads it back without evaluating code.
 */
export function sidenoteOpen(tag: string, { id, note }: SidenoteAttrs): string {
  return `<${tag} id="${id}" note={${JSON.stringify(note)}}>`;
}

/** Reads a sidenote's opening tag. Throws when `note` is not the JSON string draft writes. */
export function readSidenote(tag: string, open: string): SidenoteAttrs & { side: Side } {
  const jsx = parseOpen(tag, open);
  const side = attr(jsx, "side") === "left" ? "left" : "right";
  return { id: stringAttr(jsx, "id"), note: noteAttr(jsx), side };
}

/** Swaps only the note in an opening tag, so props like `side` survive edits. */
export function rewriteNote(tag: string, open: string, note: string): string {
  const position = findAttr(parseOpen(tag, open), "note")?.position;
  const start = position?.start.offset;
  const end = position?.end.offset;
  if (start === undefined || end === undefined) {
    throw new Error(`draft: <${tag}> has no note to rewrite: ${open}`);
  }
  return `${open.slice(0, start)}note={${JSON.stringify(note)}}${open.slice(end)}`;
}

function parseOpen(tag: string, open: string): MdxJsxTextElement {
  const element = parseMdx(`${open}x</${tag}>`).children[0];
  const jsx = element?.type === "paragraph" ? element.children[0] : undefined;
  if (jsx?.type !== "mdxJsxTextElement") {
    throw new Error(`draft: not a <${tag}> tag: ${open}`);
  }
  return jsx;
}

function findAttr(element: MdxJsxTextElement, name: string) {
  return element.attributes.find(
    (a): a is MdxJsxAttribute => a.type === "mdxJsxAttribute" && a.name === name,
  );
}

function attr(element: MdxJsxTextElement, name: string) {
  return findAttr(element, name)?.value;
}

function stringAttr(element: MdxJsxTextElement, name: string): string {
  const value = attr(element, name);
  if (typeof value !== "string") {
    throw new Error(`draft: <${element.name}> needs a string ${name}="…"`);
  }
  return value;
}

function noteAttr(element: MdxJsxTextElement): string {
  const value = attr(element, "note");
  const note: unknown = typeof value === "object" && value !== null && JSON.parse(value.value);
  if (typeof note !== "string") {
    throw new Error(`draft: <${element.name}> needs note={"…"}`);
  }
  return note;
}

/** Short and unique enough within one post; likes are keyed by it, so it never changes. */
export function newSidenoteId(): string {
  return crypto.randomUUID().slice(0, 8);
}
