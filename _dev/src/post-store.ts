// Stores posts for the editor's sidecar: reads an HTML post as Markdown and saves edited Markdown as HTML.

import { readFile } from "node:fs/promises";
import { rename } from "node:fs/promises";
import { rm } from "node:fs/promises";
import { stat } from "node:fs/promises";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { hashSource } from "../draft/src/shared/hash";
import type { FileStore } from "../draft/src/shared/history";
import type { Projection } from "./projection";
import { projectPost } from "./projection";
import { reprojectPost } from "./projection";

// The largest post is 73 KiB. The bound keeps a wrong path from loading a large file into memory.
const POST_BYTES_LIMIT = 4 * 1024 * 1024;

/** Returns a store whose files are the Markdown projections of the HTML posts under `root`. */
export function postStore(root: string): FileStore {
  const projections = new Map<string, Projection>();
  const current = async (file: string): Promise<Projection> => {
    const html = await readPost(path.join(root, file));
    const cached = projections.get(file);
    if (cached?.html === html) {
      return cached;
    }
    const projection = projectPost(html);
    if (projection === null) {
      throw new Error(
        `${file} must contain exactly one <article>; the editor works on that element's direct children`,
      );
    }
    projections.set(file, projection);
    return projection;
  };
  return {
    read: async (file) => {
      const { markdown } = await current(file);
      return { hash: hashSource(markdown), source: markdown };
    },
    write: async (file, source) => {
      const next = reprojectPost(await current(file), source);
      await writeAtomically(path.join(root, file), next.html);
      projections.set(file, next);
      return hashSource(source);
    },
  };
}

async function readPost(file: string): Promise<string> {
  const { size } = await stat(file);
  if (size > POST_BYTES_LIMIT) {
    throw new Error(`${file} is ${size} bytes; a post must be at most ${POST_BYTES_LIMIT} bytes`);
  }
  return readFile(file, "utf8");
}

// The temporary name starts with a dot, so the site build never publishes one left by a crash.
async function writeAtomically(file: string, text: string): Promise<void> {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.draft`);
  try {
    await writeFile(temporary, text);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
