# Dev-only post editor

This folder holds an in-page editor for the site's posts. You open a post on a local dev server,
click the pencil, edit the text in place, and the change is written to the post's HTML file.

GitHub Pages does not publish this folder. The site is built by Jekyll, and Jekyll skips every
folder whose name starts with an underscore. No file outside `_dev/` loads anything from it.

## Run it

```bash
npm --prefix _dev ci
```

```bash
npm --prefix _dev run dev
```

Open `http://localhost:8743/blog-brain-dump-on-tone.html`, or any other post. Click the pencil in the
corner, then click a paragraph. Each edit is saved as you type. The toolbar has undo, redo and
"revert all". Review the result with `git diff` before you commit.

## What can be edited

A page is a post when it has exactly one `<article>`. The editor works on the direct children of
that element. Across the 10 posts, 347 of 391 blocks are editable.

| Block in the HTML | In the editor |
| --- | --- |
| A `<p>`, `<h1>` to `<h6>`, flat `<ul>` or `<ol>`, `<pre><code>` | Text can be edited. Bold, italic, inline code and links are kept. |
| The same block with an `id`, a `class` or another attribute on its own tag | Text can be edited. The attributes stay on the block, also when a heading changes level. |
| An inline element inside such a block that Markdown cannot express: a math `<span>`, a link with `target` or `rel`, a `<time>` | The text around it can be edited. The element is one opaque piece: it can be moved or deleted, and its bytes are kept. In a paragraph it is shown as it renders. |
| A table, a figure, a display-math `<div>`, a `<blockquote>`, a list with a class on an item, a paragraph that is only one opaque piece | Cannot be edited as text. The block can be moved or deleted, and its bytes are kept. |

A block is editable only when Markdown, its kept attributes and its opaque pieces reproduce it
exactly. The editor never rewrites a block that it did not change.

## What it does not do

- It does not edit pages without an `<article>`, such as `index.html` and the `page*.html` essays.
- It does not edit text inside an opaque block or an opaque piece. In the two long research posts
  the opaque blocks are the display math, the tables and the quotes (19 of 181 blocks in
  `research-forgetting-law-proposal.html`, 20 of 128 in `research-kl-divergence.html`).
- It does not write math. To add or change a formula, edit the HTML file.
- It does not save components or expressions. A post is plain HTML, so the save is refused with a
  message that names the unsupported part.
- It does not keep the original line breaks inside a paragraph that you edit. The edited paragraph
  is written on one line. Undo restores the original bytes.
- It cannot tell which block you meant when one save both deletes a block and rewrites another of
  the same kind. The rewritten block then takes the attributes of the first unused block of its
  kind. Check ids in `git diff` after such an edit.
- While a block with a class is open in the editor, it is drawn in the style of an ordinary
  paragraph. The class is still saved.
- The line number shown beside a block is a line of the editor's Markdown view, not of the HTML
  file. "Open in editor" translates it to the HTML line.

## How it works

1. `vite dev` serves the repository root. `src/posts-plugin.ts` wraps each block of a post in an
   element that carries the block's position, and loads the editor's client.
2. The editor reads and writes Markdown. `src/projection.ts` presents the article as a Markdown
   document, one block per HTML block, and maps an edited document back to HTML.
3. `src/post-store.ts` gives that Markdown view to the editor's local file server (the "sidecar",
   bound to `127.0.0.1` and protected by a token) and writes the HTML file atomically.
4. `src/refresh.ts` polls the sidecar every 400 ms. When the post changed, it replaces only the
   blocks that changed, so a save does not reload the page, move the scroll position or close the
   open editor.

## Vendored code

`draft/` is the `draft` package from
[windsornguyen/website#32](https://github.com/windsornguyen/website/pull/32), copied at commit
`fa24f24b6610c26ba14e2a8871fb77b2be250e1f`. It began as a fork of
[esqia](https://github.com/jakubkrehel/esqia) by Jakub Krehel. Both are MIT licensed, and both
copyright notices are in `draft/LICENSE.md`.

Copied: `src/`, `tests/`, `LICENSE.md`, `README.md`. Not copied: the package's own `package.json` and
build configuration, because this folder imports the sources directly.

Local changes to the vendored files:

- `draft/src/server/server.ts` and `draft/src/vite.ts` take an optional `SourceFiles` value (root,
  path pattern, file store). The default is the original behaviour on MDX files. This folder passes
  the HTML post store.

Differences kept outside the vendored files:

- The client imports icons from Central Icons, a paid set. `vite.config.ts` aliases those imports to
  `src/central-icons.tsx`, which supplies the same names from `lucide-react` (ISC license).
- `draft/tests/roundtrip.test.ts` reads the upstream site's MDX posts and is excluded in
  `vitest.config.ts`. `tests/projection.test.ts` runs the same check over this site's posts.

## Check

```bash
npm --prefix _dev run check
```

This runs the type checker and the tests: the vendored package's tests and the tests of the HTML
adapter. The adapter's tests use every post of the site as their corpus.
