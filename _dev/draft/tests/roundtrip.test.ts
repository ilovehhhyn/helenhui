import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { getSchema } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { describe, expect, it } from "vitest";
import { createExtensions } from "../src/client/editor";
import { parseRun } from "../src/client/parse-run";
import { fingerprint, serializeBlock, serializeRun } from "../src/client/serialize-run";
import type { Templates } from "../src/client/templates";
import { blockType, detectStyle, parseMdx } from "../src/shared/markdown";
import { splitRuns } from "../src/shared/runs";

// The site's own posts are the corpus: every one must survive an edit-free round trip.
const REPOS = [path.resolve(import.meta.dirname, "../../../../content")];

function contentFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) {
      return [];
    }
    if (statSync(full).isDirectory()) {
      return contentFiles(full);
    }
    return name.endsWith(".mdx") ? [full] : [];
  });
}

const SMARTYPANTS = { dashes: false } as const;
// The site renders MDX without remark-smartypants, so its posts keep typed quotes as-is.
const SITE_SMARTYPANTS = false as const;

const schema = getSchema(
  createExtensions({
    config: {
      sidenoteTag: null,
      marks: [],
      smartypants: SMARTYPANTS,
      snippets: [],
    },
    slash: { onChange: () => undefined, onKeyDown: () => false },
    spacers: true,
    templates: {} as Templates,
  }),
);

function runs(source: string): string[] {
  const blocks = parseMdx(source).children.map((node) => ({
    end: node.position?.end.offset ?? 0,
    start: node.position?.start.offset ?? 0,
    type: blockType(node),
  }));
  return splitRuns(blocks).map((run) => source.slice(run[0]?.start ?? 0, run.at(-1)?.end ?? 0));
}

function strip(node: PMNode) {
  return fingerprint(node);
}

function blockSources(slice: string): { block: PMNode; text: string }[] {
  const tree = parseMdx(slice);
  const blocks: { block: PMNode; text: string }[] = [];
  parseRun(slice, schema, SITE_SMARTYPANTS).doc.forEach((block, _offset, index) => {
    const original = tree.children[index];
    blocks.push({
      block,
      text: slice.slice(original?.position?.start.offset ?? 0, original?.position?.end.offset ?? 0),
    });
  });
  return blocks;
}

const files = REPOS.flatMap(contentFiles);

describe("round trip over real content", () => {
  it("finds content", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    const name = path.relative(path.resolve(import.meta.dirname, "../.."), file);
    const source = readFileSync(file, "utf8");
    const style = { ...detectStyle(source), smartypants: SITE_SMARTYPANTS };

    it(`${name}: untouched runs are written back byte for byte`, () => {
      for (const slice of runs(source)) {
        const { doc, originals } = parseRun(slice, schema, SITE_SMARTYPANTS);
        expect(serializeRun(doc, originals, style)).toBe(slice);
      }
    });

    it(`${name}: every block survives serialize → parse`, () => {
      for (const slice of runs(source)) {
        const node = parseRun(slice, schema, SITE_SMARTYPANTS).doc;
        node.forEach((block) => {
          const text = serializeBlock(block, style);
          const reparsed = parseRun(text, schema, SITE_SMARTYPANTS).doc.firstChild;
          const padded = block.textContent !== block.textContent.trim();
          const actual = padded
            ? { text: reparsed && serializeBlock(reparsed, style) }
            : { block: reparsed && strip(reparsed), text };
          const expected = padded ? { text } : { block: strip(block), text };
          expect(actual).toEqual(expected);
        });
      }
    });
  }

  it("most blocks serialize to their exact source", () => {
    const differing: string[] = [];
    let total = 0;
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const style = { ...detectStyle(source), smartypants: SITE_SMARTYPANTS };
      for (const slice of runs(source)) {
        for (const { block, text } of blockSources(slice)) {
          total++;
          const serialized = serializeBlock(block, style);
          if (serialized !== text) {
            differing.push(`- ${JSON.stringify(text)}\n+ ${JSON.stringify(serialized)}`);
          }
        }
      }
    }
    const same = total - differing.length;
    expect(
      same / total,
      `${same}/${total} blocks byte-identical when re-serialized\n${differing.slice(0, 15).join("\n")}`,
    ).toBeGreaterThan(0.9);
  });
});

describe("smartypants", () => {
  it("shows curled quotes and saves straight ones", () => {
    const style = { ...detectStyle(""), smartypants: SMARTYPANTS };
    const node = parseRun(`I don't think "so"... -- maybe`, schema, SMARTYPANTS).doc;
    expect(node.textContent).toBe("I don’t think “so”… -- maybe");
    expect(serializeBlock(node.firstChild as PMNode, style)).toBe(`I don't think "so"... -- maybe`);
  });
});

describe("line breaks the editor adds", () => {
  const style = { ...detectStyle(""), smartypants: false as const };
  const build = (content: object[]) => PMNode.fromJSON(schema, { content, type: "doc" });
  const paragraph = (text: string) => ({
    content: [{ text, type: "text" }],
    type: "paragraph",
  });
  const spacer = { attrs: { auto: true }, type: "spacer" };
  const chosenSpacer = { type: "spacer" };

  it("keeps one automatic break between paragraphs, even when two were added", () => {
    const doc = build([paragraph("One."), spacer, spacer, paragraph("Two.")]);
    expect(serializeRun(doc, new Map(), style)).toBe("One.\n\n<br />\n\nTwo.");
  });

  it("drops an automatic break with no paragraph after it", () => {
    const doc = build([paragraph("One."), spacer, { type: "paragraph" }]);
    expect(serializeRun(doc, new Map(), style)).toBe("One.");
  });

  it("keeps a break the writer added, even on its own", () => {
    const doc = build([chosenSpacer, { type: "paragraph" }]);
    expect(serializeRun(doc, new Map(), style)).toBe("<br />");
  });
});
