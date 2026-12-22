import type { Plugin } from "vite";
import remarkDraft from "./remark";
import {
  type DraftOptions,
  type SourceFiles,
  sidecarAddress,
  startSidecar,
} from "./server/server";

export type { DraftOptions } from "./server/server";

// Set once the plugin applies, so builds and typegen leave MDX untagged.
let serving = false;

/** Tags each top-level MDX block with its source range, only under `vite dev`. */
export function remarkDraftWhileServing() {
  const transform = remarkDraft();
  return (...args: Parameters<typeof transform>) => {
    if (serving) {
      transform(...args);
    }
  };
}

// Only the interactive dev server. Tooling such as `react-router typegen` and `vp fmt`
// also loads the config in serve mode, without NODE_ENV=development; the editor has no
// place there.
const devServerOnly: Plugin["apply"] = (_, { command }) =>
  command === "serve" && process.env.NODE_ENV === "development";

/** Starts the file-writing sidecar under `vite dev` and hands the client its address. */
export function draft(options: DraftOptions = {}, files?: SourceFiles): Plugin {
  return {
    name: "draft",
    apply: devServerOnly,
    async config() {
      serving = true;
      const root = process.cwd();
      const { url, token } = sidecarAddress(root);
      await startSidecar(root, options, files);
      return {
        define: {
          "process.env.DRAFT_TOKEN": JSON.stringify(token),
          "process.env.DRAFT_URL": JSON.stringify(url),
        },
      };
    },
  };
}
