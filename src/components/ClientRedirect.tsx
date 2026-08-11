"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Server Component redirect() is currently confirmed broken in this app —
// see SECURITY-AUDIT-2026-08-11.md's root-cause writeup. It throws the
// special NEXT_REDIRECT digest correctly, which does halt rendering of
// whatever comes after it (so guard-clause call sites don't leak data), but
// Next.js isn't converting that into a real HTTP 3xx response for a direct/
// hard navigation — reproduced in a from-scratch minimal page on both
// next@16.2.12 and next@16.3.0 with `next build && next start`, so a
// version bump alone won't fix it either.
//
// This is the same client-side-redirect pattern already proven safe in this
// app (AdminShellClient's profile-photo mandate). Render this in place of a
// server-side `redirect()` call for any guard clause: it shows nothing
// sensitive (the parent bailed out before fetching/rendering real data) and
// pushes the real navigation the moment the client hydrates — which is a
// safe degradation for the ~100% of traffic that's a real browser. It does
// NOT produce a true HTTP redirect for a non-JS client (curl, most bots) —
// revisit once the underlying Next.js issue is fixed upstream.
export default function ClientRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(to);
  }, [router, to]);
  return null;
}
