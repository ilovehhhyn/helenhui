// Invariant: a block is offered as Markdown only when Markdown reproduces it, and a save never writes what HTML cannot hold.

import { expect, it } from "vitest";
import { htmlOfMarkdown } from "../src/block-markdown";
import { markdownOfBlock } from "../src/block-markdown";
import { UnsupportedMarkdownError } from "../src/block-markdown";

const PLAIN_BLOCKS: [html: string, markdown: string][] = [
  ["<p>plain text</p>", "plain text"],
  ["<p>a <strong>bold</strong> and <em>soft</em> <code>word</code></p>", "a **bold** and *soft* `word`"],
  ['<p>see <a href="page1.html">this</a></p>', "see [this](page1.html)"],
  ["<h2>Section</h2>", "## Section"],
  ["<ul>\n    <li>one</li>\n    <li>two</li>\n</ul>", "* one\n* two"],
  ["<ol><li>one</li><li>two</li></ol>", "1. one\n2. two"],
  ["<p>first<br>second</p>", "first<br />second"],
  ["<p>f{x} &lt; 3 and b*c</p>", "f\\{x} \\< 3 and b\\*c"],
];

const LOSSY_BLOCKS: string[] = [
  '<p class="author-byline">By Helen</p>',
  '<h2 id="results">Results</h2>',
  '<p><a href="https://example.com" target="_blank" rel="noopener">out</a></p>',
  '<p>where <span class="math-inline">$x$</span> is small</p>',
  '<div class="math-display">$$x$$</div>',
  "<table><tr><td>1</td></tr></table>",
  '<figure><img src="a.png" alt=""><figcaption>a</figcaption></figure>',
];

const UNSUPPORTED_MARKDOWN: [markdown: string, nodeType: string][] = [
  ["<Callout>\n\ntext\n\n</Callout>", "mdxJsxFlowElement"],
  ["a <Sidenote>b</Sidenote> c", "mdxJsxTextElement"],
  ["value {1 + 1}", "mdxTextExpression"],
  ['import x from "y"', "mdxjsEsm"],
  ['<br className="tall" />', "mdxJsxFlowElement"],
];

it("a plain block becomes Markdown that renders back to the same elements", () => {
  for (const [html, markdown] of PLAIN_BLOCKS) {
    expect(markdownOfBlock(html), html).toBe(markdown);
    expect(markdownOfBlock(htmlOfMarkdown(markdown, "")), markdown).toBe(markdown);
  }
});

it("a block whose attributes or elements Markdown would drop has no Markdown form", () => {
  for (const html of LOSSY_BLOCKS) {
    expect(markdownOfBlock(html), html).toBeNull();
  }
});

it("Markdown with a component, an expression or an import is rejected by name", () => {
  for (const [markdown, nodeType] of UNSUPPORTED_MARKDOWN) {
    expect(() => htmlOfMarkdown(markdown, ""), markdown).toThrow(UnsupportedMarkdownError);
    expect(() => htmlOfMarkdown(markdown, ""), markdown).toThrow(
      `unsupported Markdown node \`${nodeType}\`; a post is plain HTML`,
    );
  }
});

it("Markdown that is not exactly one block is rejected with the count", () => {
  expect(() => htmlOfMarkdown("one\n\ntwo", "")).toThrow(
    "a saved block must be exactly one Markdown block, found 2",
  );
  expect(() => htmlOfMarkdown("", "")).toThrow("found 0");
});

it("a rendered list is indented like the post, and code keeps its own lines", () => {
  expect(htmlOfMarkdown("* one\n* two", "  ")).toBe(
    "<ul>\n      <li>one</li>\n      <li>two</li>\n  </ul>",
  );
  expect(htmlOfMarkdown("```\na\n  b\n```", "  ")).toBe("<pre><code>a\n  b\n</code></pre>");
});
