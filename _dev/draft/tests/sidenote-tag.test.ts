import { describe, expect, it } from "vitest";
import {
  newSidenoteId,
  readSidenote,
  rewriteNote,
  type SidenoteAttrs,
  sidenoteOpen,
} from "../src/client/sidenote-tag";
import { parseMdx } from "../src/shared/markdown";

// The opening tag is the only place a sidenote's text lives, so it must survive a
// write → read cycle exactly, including text that is hostile to MDX and JSON.
describe("sidenote tags", () => {
  const attrs: SidenoteAttrs = {
    id: "k3f9a1b2",
    note: 'Quotes " and braces } and <tags> and\na newline.',
  };

  it("round-trips through the opening tag", () => {
    expect(readSidenote("Sidenote", sidenoteOpen("Sidenote", attrs))).toEqual({
      ...attrs,
      side: "right",
    });
  });

  it("writes MDX that parses as one inline element around the text", () => {
    const source = `Before ${sidenoteOpen("Sidenote", attrs)}the phrase</Sidenote> after.`;
    const paragraph = parseMdx(source).children[0];
    expect(paragraph?.type).toBe("paragraph");
    const kinds = paragraph?.type === "paragraph" ? paragraph.children.map((c) => c.type) : [];
    expect(kinds).toEqual(["text", "mdxJsxTextElement", "text"]);
  });

  it("rewrites the note without touching the other props", () => {
    const open = `<Sidenote id="a1" side="left" note={"old"} data-x="1">`;
    const rewritten = rewriteNote("Sidenote", open, "new }");
    expect(rewritten).toBe(`<Sidenote id="a1" side="left" note={"new }"} data-x="1">`);
    expect(readSidenote("Sidenote", rewritten)).toEqual({ id: "a1", note: "new }", side: "left" });
  });

  it("refuses notes it cannot read without evaluating code", () => {
    expect(() => readSidenote("Sidenote", `<Sidenote id="a" note={makeNote()}>`)).toThrow();
    expect(() => readSidenote("Sidenote", `<Sidenote id="a" note={1}>`)).toThrow(/note/);
    expect(() => readSidenote("Sidenote", `<Sidenote note={"x"}>`)).toThrow(/id/);
  });

  it("makes ids that differ", () => {
    expect(newSidenoteId()).not.toBe(newSidenoteId());
  });
});
