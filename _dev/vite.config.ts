// Configures the dev-only server that serves the site from the repository root with the in-page editor mounted.

import path from "node:path";
import { defineConfig } from "vite";
import { draft } from "./draft/src/vite";
import { postStore } from "./src/post-store";
import { posts } from "./src/posts-plugin";

const devRoot = import.meta.dirname;
const siteRoot = path.resolve(devRoot, "..");
// One above the port of the plain static preview in .claude/launch.json, so both can run.
const DEV_PORT = 8743;

export default defineConfig({
  appType: "mpa",
  cacheDir: path.join(devRoot, "node_modules/.vite"),
  optimizeDeps: { entries: [path.join(devRoot, "src/client.tsx")] },
  plugins: [
    draft({}, { pattern: /\.html$/, root: siteRoot, store: postStore(siteRoot) }),
    posts(siteRoot),
  ],
  publicDir: false,
  resolve: {
    alias: [
      // The vendored client imports a paid icon set; the same names are served from lucide-react.
      { find: /^central-icons\/.+$/, replacement: path.join(devRoot, "src/central-icons.tsx") },
    ],
  },
  root: siteRoot,
  server: {
    port: DEV_PORT,
    strictPort: true,
    // The sidecar rewrites posts while an editor is open. A full reload would close that editor,
    // so src/refresh.ts updates the page instead.
    watch: { ignored: ["**/*.html"] },
  },
});
