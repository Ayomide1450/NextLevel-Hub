import Link from "next/link";
import { GraduationCap } from "lucide-react";

// Next.js convention: this file automatically renders for any 404 (unmatched
// route, or an explicit notFound() call anywhere in the app).
export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="max-w-[440px] text-center">
        <div className="w-14 h-14 rounded-2xl bg-ink flex items-center justify-center mx-auto mb-6">
          <GraduationCap size={24} className="text-white" />
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep mb-2">Error 404</div>
        <h1 className="font-display text-[28px] text-ink font-semibold mb-2">This gate doesn&apos;t exist</h1>
        <p className="text-ink/65 text-[15px] mb-8">
          The page you&apos;re looking for may have moved, been renamed, or never existed. Let&apos;s get you back on track.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center mb-8">
          <Link href="/" className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl">Go home</Link>
          <Link href="/contact" className="border-[1.5px] border-line-2 text-ink font-semibold text-sm px-6 py-3 rounded-xl">Contact support</Link>
        </div>
        {/* Recovery links for automated/agent traffic hitting a dead link —
            a sitemap and llms.txt let a crawler or agent re-orient itself
            instead of just seeing a dead end. Plain text links, not styled
            as primary actions, since a human rarely wants these. */}
        <p className="font-mono text-[12px] text-ink/50">
          <Link href="/opportunities" className="underline hover:text-ink">Browse opportunities</Link>
          {" · "}
          <Link href="/sitemap.xml" className="underline hover:text-ink">Sitemap</Link>
          {" · "}
          <Link href="/llms.txt" className="underline hover:text-ink">llms.txt</Link>
        </p>
      </div>
    </div>
  );
}
