"use client";
import { SessionProvider } from "next-auth/react";

export default function SessionProviderWrapper({ children }: { children: React.ReactNode }) {
  return (
    // refetchInterval polls /api/auth/session every 4 minutes while a tab is
    // open — comfortably under the 5-minute updateAge in auth.config.ts, so
    // an active tab keeps sliding its own session forward and never hits the
    // 8-hour maxAge ceiling on its own. refetchOnWindowFocus covers the same
    // case for a tab that was backgrounded (laptop lid closed, switched apps)
    // and just came back — check immediately rather than waiting out the
    // interval, so a stale "logged in" UI state doesn't linger.
    <SessionProvider refetchInterval={4 * 60} refetchOnWindowFocus={true}>
      {children}
    </SessionProvider>
  );
}
