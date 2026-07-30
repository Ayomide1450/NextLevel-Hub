import { Loader2 } from "lucide-react";

// Shared by every loading.tsx (root, app, admin, recruiter) — Next.js
// renders this via Suspense while a dynamically-rendered page's server work
// is still in flight, instead of leaving the previous page frozen with no
// feedback. Deliberately minimal: no data dependencies, no client state, so
// it can never itself be the thing that fails.
export default function PageLoadingFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <Loader2 size={28} className="animate-spin text-ink/30" />
    </div>
  );
}
