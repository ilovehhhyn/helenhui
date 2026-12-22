// Serves each post tagged for the editor under `vite dev`, and points "open in editor" at the HTML source line.

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";
import { sidecarAddress } from "../draft/src/server/server";
import type { WrapperFields } from "../draft/src/shared/wrapper";
import { sourceBlocks } from "../draft/src/shared/wrapper";
import { parseArticle } from "./article";
import { htmlLineOfBlock } from "./tag-post";
import { tagPost } from "./tag-post";

const CLIENT_ENTRY = "/_dev/src/client.tsx";
const OPEN_ROUTE = "/__open-in-editor";
// The sidecar runs in this process and answers from memory or one file read.
const SIDECAR_TIMEOUT_MS = 5000;
const OPEN_TARGET = /^(?<file>.+\.html):(?<line>\d+):\d+$/;

type MarkdownSource = Readonly<{ fields: WrapperFields[]; source: string }>;

/** Tags posts for the editor and loads its client, on the dev server only. */
export function posts(siteRoot: string): Plugin {
  return {
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url?.startsWith(`${OPEN_ROUTE}?`) !== true) {
          next();
          return;
        }
        openTarget(siteRoot, request.url).then((url) => {
          request.url = url;
          next();
        }, next);
      });
    },
    name: "posts",
    transformIndexHtml: {
      handler: async (html, context) => {
        const article = parseArticle(html);
        if (article === null) {
          return html;
        }
        const file = path.relative(siteRoot, context.filename).split(path.sep).join("/");
        const { fields } = await markdownSource(file);
        return {
          html: tagPost(article, fields),
          tags: [{ attrs: { src: CLIENT_ENTRY, type: "module" }, injectTo: "body", tag: "script" }],
        };
      },
      order: "pre",
    },
  };
}

// Asks the sidecar, because its store holds the Markdown the editor last wrote for this post.
async function markdownSource(file: string): Promise<MarkdownSource> {
  const { token, url } = sidecarAddress(process.cwd());
  const response = await fetch(`${url}/source?file=${encodeURIComponent(file)}`, {
    headers: { "x-draft-token": token },
    signal: AbortSignal.timeout(SIDECAR_TIMEOUT_MS),
  });
  const body = (await response.json()) as { error?: string; hash?: string; source?: string };
  if (!response.ok || body.hash === undefined || body.source === undefined) {
    throw new Error(
      `the draft sidecar could not read ${file}: ${body.error ?? response.status}; start the server with \`npm run dev\` in _dev`,
    );
  }
  return { fields: sourceBlocks(body.source, file, body.hash), source: body.source };
}

// The client asks for a line of the Markdown document. The file on disk is HTML, so the line is translated.
async function openTarget(siteRoot: string, url: string): Promise<string> {
  const target = new URL(url, "http://localhost").searchParams.get("file") ?? "";
  const { file, line } = OPEN_TARGET.exec(target)?.groups ?? {};
  if (file === undefined || line === undefined) {
    return url;
  }
  const { fields, source } = await markdownSource(file);
  const absolute = path.join(siteRoot, file);
  const article = parseArticle(await readFile(absolute, "utf8"));
  if (article === null) {
    throw new Error(`${file} must contain exactly one <article> to be opened at a block`);
  }
  const linesBefore = source.split("\n").slice(0, Number(line) - 1);
  const markdownOffset = linesBefore.join("\n").length + (linesBefore.length > 0 ? 1 : 0);
  const htmlLine = htmlLineOfBlock(article, fields, markdownOffset);
  return `${OPEN_ROUTE}?file=${encodeURIComponent(`${absolute}:${htmlLine}:1`)}`;
}
