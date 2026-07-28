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
    // Vitest's own default include pattern also matches "*.spec.ts", which
    // would otherwise sweep up the Playwright specs under e2e/ and try to
    // run them with Vitest's runner (incompatible test/expect globals, no
    // webServer/baseURL) — see playwright.config.ts for those instead.
    exclude: ["**/node_modules/**", "e2e/**"],
  },
});
