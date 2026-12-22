// Lists the site's own posts, the corpus that every lossless-conversion test runs over.

import { readdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArticle } from "../src/article";

export type SitePost = Readonly<{ file: string; html: string }>;

const SITE_ROOT = path.resolve(import.meta.dirname, "../..");

/** Returns every top-level page of the site that has exactly one article, sorted by name. */
export function sitePosts(): SitePost[] {
  return readdirSync(SITE_ROOT)
    .filter((name) => name.endsWith(".html"))
    .sort()
    .map((file) => ({ file, html: readFileSync(path.join(SITE_ROOT, file), "utf8") }))
    .filter(({ html }) => parseArticle(html) !== null);
}
