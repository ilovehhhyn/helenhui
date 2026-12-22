// Invariant: a block is offered as Markdown only when Markdown reproduces it, and a save never writes what HTML cannot hold.

import { expect, it } from "vitest";
import type { BlockRendering } from "../src/block-markdown";
import { htmlOfMarkdown } from "../src/block-markdown";
import { markdownOfBlock } from "../src/block-markdown";
import { UnsupportedMarkdownError } from "../src/block-markdown";

const PLAIN: BlockRendering = { indent: "", pieces: new Map() };
const INDENTED: BlockRendering = { indent: "  ", pieces: new Map() };
const MATH = '<span class="math-inline">$\\pi_{\\theta}$</span>';
const PIECE = /<HtmlInline id="[0-9a-f]{40}" \/>/;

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

// The root tag's attributes are kept with the block, so they are not part of its Markdown.
const BLOCKS_WITH_ROOT_ATTRIBUTES: [html: string, markdown: string][] = [
  ['<h2 id="results">Results</h2>', "## Results"],
  ['<p class="article-meta">september</p>', "september"],
  ['<p title="a > b" id="x">text</p>', "text"],
];

const LOSSY_BLOCKS: string[] = [
  '<p><a href="https://example.com" target="_blank" rel="noopener">out</a></p>',
  '<div class="math-display">$$x$$</div>',
  "<table><tr><td>1</td></tr></table>",
  '<figure><img src="a.png" alt=""><figcaption>a</figcaption></figure>',
  '<ul><li>one</li><li class="nested">two</li></ul>',
];

const UNSUPPORTED_MARKDOWN: [markdown: string, message: string][] = [
  ["<Callout>\n\ntext\n\n</Callout>", "unsupported Markdown node `mdxJsxFlowElement`; a post is plain HTML"],
  ["a <Sidenote>b</Sidenote> c", "unsupported Markdown node `mdxJsxTextElement`; a post is plain HTML"],
  ["value {1 + 1}", "unsupported Markdown node `mdxTextExpression`; a post is plain HTML"],
  ['import x from "y"', "unsupported Markdown node `mdxjsEsm`; a post is plain HTML"],
  ['<br className="tall" />', "unsupported Markdown node `mdxJsxFlowElement`; a post is plain HTML"],
  ['a <HtmlInline id="abc" /> b', "unknown inline piece `abc`; an opaque inline element can be moved or deleted"],
];

it("a plain block becomes Markdown that renders back to the same elements", () => {
  for (const [html, markdown] of PLAIN_BLOCKS) {
    expect(markdownOfBlock(html)?.markdown, html).toBe(markdown);
    expect(markdownOfBlock(htmlOfMarkdown(markdown, PLAIN))?.markdown, markdown).toBe(markdown);
  }
});

it("a block whose root tag has attributes is Markdown of its content only", () => {
  for (const [html, markdown] of BLOCKS_WITH_ROOT_ATTRIBUTES) {
    expect(markdownOfBlock(html)?.markdown, html).toBe(markdown);
  }
});

it("an inline element that Markdown cannot express becomes one opaque piece that renders back byte for byte", () => {
  const html = `<p>where ${MATH} is <em>small</em> and <a href="x.html" target="_blank">far</a></p>`;

  const converted = markdownOfBlock(html);
  const rendered = htmlOfMarkdown(converted?.markdown ?? "", { indent: "", pieces: converted?.pieces ?? new Map() });

  expect(converted?.markdown).toMatch(
    new RegExp(`^where ${PIECE.source} is \\*small\\* and ${PIECE.source}$`),
  );
  expect([...(converted?.pieces.values() ?? [])]).toEqual([
    MATH,
    '<a href="x.html" target="_blank">far</a>',
  ]);
  expect(rendered).toBe(html);
});

it("a list whose items hold opaque pieces stays one tight list", () => {
  const html = `<ul><li>${MATH} is the policy, ${MATH} again</li><li>plain</li></ul>`;

  const converted = markdownOfBlock(html);

  expect(converted?.markdown).toMatch(
    new RegExp(`^\\* ${PIECE.source} is the policy, ${PIECE.source} again\\n\\* plain$`),
  );
});

it("a block that Markdown would change has no Markdown form", () => {
  for (const html of LOSSY_BLOCKS) {
    expect(markdownOfBlock(html), html).toBeNull();
  }
});

it("Markdown with a component, an expression, an import or an unknown piece is rejected by name", () => {
  for (const [markdown, message] of UNSUPPORTED_MARKDOWN) {
    expect(() => htmlOfMarkdown(markdown, PLAIN), markdown).toThrow(UnsupportedMarkdownError);
    expect(() => htmlOfMarkdown(markdown, PLAIN), markdown).toThrow(message);
  }
});

it("Markdown that is not exactly one block is rejected with the count", () => {
  expect(() => htmlOfMarkdown("one\n\ntwo", PLAIN)).toThrow(
    "a saved block must be exactly one Markdown block, found 2",
  );
  expect(() => htmlOfMarkdown("", PLAIN)).toThrow("found 0");
});

it("a rendered list is indented like the post, and code keeps its own lines", () => {
  expect(htmlOfMarkdown("* one\n* two", INDENTED)).toBe(
    "<ul>\n      <li>one</li>\n      <li>two</li>\n  </ul>",
  );
  expect(htmlOfMarkdown("```\na\n  b\n```", INDENTED)).toBe("<pre><code>a\n  b\n</code></pre>");
});
