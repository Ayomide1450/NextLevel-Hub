import { defineConfig } from "vitest/config";
import path from "path";

// Manual alias instead of vite-tsconfig-paths — that package is ESM-only and
// conflicts with how Vitest loads this config file on some setups (notably
// Windows), causing a "resolved to an ESM file" build error. A plain path
// alias avoids the dependency (and the problem) entirely.
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    globals: true,
  },
});
