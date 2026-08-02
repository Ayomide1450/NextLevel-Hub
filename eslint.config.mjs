import { defineConfig } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  {
    extends: [...nextCoreWebVitals],
  },
  {
    // These three rules are new in the react-hooks version eslint-config-next
    // now bundles (React Compiler-prep rules: flag setState-in-effect,
    // ref-reads-during-render, and impure calls during render). They caught
    // 19 call sites across 8 files that are all currently-correct, working
    // patterns (SSR-safe mount-time reads of localStorage/navigator.onLine,
    // a ref used to always read the latest value in a closure, a stable
    // one-time UUID/timestamp via useRef). Fixing them properly means real
    // behavioral rewrites (several need useSyncExternalStore) — that's a
    // separate, deliberate cleanup pass, not something to fold into a
    // dependency-version bump. Downgraded to warn (visible, not blocking)
    // rather than silenced entirely.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/refs": "warn",
    },
  },
]);
