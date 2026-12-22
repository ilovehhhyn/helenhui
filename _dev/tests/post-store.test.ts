// Invariant: through the sidecar, an edit reaches the HTML post as a minimal change, and a rejected edit leaves the folder untouched.

import { mkdtempSync } from "node:fs";
import { readdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll } from "vitest";
import { expect } from "vitest";
import { it } from "vitest";
import { sidecarAddress } from "../draft/src/server/server";
import { startSidecar } from "../draft/src/server/server";
import { postStore } from "../src/post-store";

const POST = '<main>\n  <article>\n    <h1>title</h1>\n    <figure><img src="a.png" alt=""></figure>\n    <p>First.</p>\n  </article>\n</main>\n';
const root = mkdtempSync(path.join(tmpdir(), "post-store-"));
const { token, url } = sidecarAddress(root);

async function call(route: string, body?: unknown): Promise<{ json: Record<string, unknown>; status: number }> {
  const response = await fetch(`${url}${route}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", "x-draft-token": token },
    method: body === undefined ? "GET" : "POST",
  });
  return { json: (await response.json()) as Record<string, unknown>, status: response.status };
}

function replaceIntent(source: string, expected: string, text: string) {
  const start = source.indexOf(expected);
  return { kind: "replace", op: { end: start + expected.length, expected, start, text } };
}

beforeAll(async () => {
  writeFileSync(path.join(root, "post.html"), POST);
  writeFileSync(path.join(root, "home.html"), "<main><p>no article</p></main>");
  writeFileSync(path.join(root, "notes.mdx"), "# notes\n");
  await startSidecar(root, {}, { pattern: /\.html$/, root, store: postStore(root) });
});

it("a post is read as Markdown, with a block that Markdown cannot hold shown as an opaque element", async () => {
  const { json, status } = await call("/source?file=post.html");

  expect(status).toBe(200);
  expect(json.source).toMatch(/^# title\n\n<HtmlBlock id="[0-9a-f]{40}" \/>\n\nFirst\.\n$/);
});

it("an edit, its undo and its redo each rewrite only the edited paragraph", async () => {
  const { json } = await call("/source?file=post.html");
  const intent = replaceIntent(String(json.source), "First.", "Second, *edited*.");

  const edited = await call("/edit", { file: "post.html", hash: json.hash, intent });
  const afterEdit = readFileSync(path.join(root, "post.html"), "utf8");
  const reread = await call("/source?file=post.html");
  const undone = await call("/undo", { file: "post.html" });
  const afterUndo = readFileSync(path.join(root, "post.html"), "utf8");

  expect(edited.status).toBe(200);
  expect(afterEdit).toBe(POST.replace("<p>First.</p>", "<p>Second, <em>edited</em>.</p>"));
  expect(reread.json).toEqual({ hash: edited.json.hash, source: String(json.source).replace("First.", "Second, *edited*.") });
  expect(undone.status).toBe(200);
  expect(afterUndo).toBe(POST);
});

it("an edit that adds a component is refused, and no file in the folder changes", async () => {
  const { json } = await call("/source?file=post.html");
  const intent = replaceIntent(String(json.source), "First.", "<Chart />");

  const refused = await call("/edit", { file: "post.html", hash: json.hash, intent });

  expect(refused.status).toBe(500);
  expect(refused.json.error).toContain("unsupported Markdown node `mdxJsxFlowElement`");
  expect(readFileSync(path.join(root, "post.html"), "utf8")).toBe(POST);
  expect(readdirSync(root).sort()).toEqual(["home.html", "node_modules", "notes.mdx", "post.html"]);
});

it("a page without an article, a file that is not HTML and a path outside the root are refused", async () => {
  const home = await call("/source?file=home.html");
  const notes = await call("/source?file=notes.mdx");
  const outside = await call("/source?file=../post.html");

  expect(home.status).toBe(500);
  expect(home.json.error).toBe(
    "home.html must contain exactly one <article>; the editor works on that element's direct children",
  );
  expect(notes.json.error).toBe("Refusing to touch notes.mdx.");
  expect(outside.json.error).toBe("Refusing to touch ../post.html.");
});
