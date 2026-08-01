import { GraduationCap } from "lucide-react";

// Shared by every loading.tsx that isn't given a shaped skeleton (see
// src/components/ui/skeletons/*) — Next.js renders this via Suspense while a
// dynamically-rendered page's server work is still in flight, instead of
// leaving the previous page frozen with no feedback. Deliberately minimal:
// no data dependencies, no client state, so it can never itself be the thing
// that fails. Uses the same gold-badge brand mark as the sidebar logo
// (src/components/layout/Sidebar.tsx) so a loading page still feels branded
// rather than a bare generic spinner.
export default function PageLoadingFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-gold flex items-center justify-center animate-pulse2">
          <GraduationCap size={20} className="text-ink" />
        </span>
        <div className="w-24 h-1 rounded-full bg-muted overflow-hidden">
          <div className="h-full w-1/3 rounded-full bg-gold animate-loading-bar" />
        </div>
      </div>
    </div>
  );
}
