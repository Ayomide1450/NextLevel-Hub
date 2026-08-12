"use client";
import { createContext, useContext } from "react";

/**
 * Makes the per-request CSP nonce (see src/proxy.ts) available to Client
 * Components without threading it through every prop chain. `headers()` is
 * server-only, so a handful of genuinely data-driven inline styles that live
 * inside Client Components (progress-bar widths, FadeInSection's
 * transitionDelay) can't call it directly the way Server Components do
 * (e.g. src/app/opportunities/[id]/page.tsx's JSON-LD <script>). Seeded once
 * in the root layout (already a Server Component reading headers() for
 * unrelated reasons — see that file) and consumed via useNonce() wherever a
 * Client Component needs to render a nonce'd <style> tag instead of a raw
 * style="" attribute, which is what let style-src drop 'unsafe-inline'.
 */
const NonceContext = createContext<string | undefined>(undefined);

export function NonceProvider({ nonce, children }: { nonce: string | undefined; children: React.ReactNode }) {
  return <NonceContext.Provider value={nonce}>{children}</NonceContext.Provider>;
}

export function useNonce(): string | undefined {
  return useContext(NonceContext);
}
