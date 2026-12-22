// Runs the vendored editor's tests and the post adapter's tests in Node.

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // This vendored test reads the upstream site's MDX posts, which this repository does not have.
    // tests/projection.test.ts runs the same edit-free round trip over this site's posts.
    exclude: ["draft/tests/roundtrip.test.ts"],
    include: ["draft/tests/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
