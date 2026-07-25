import Link from "next/link";
import { GraduationCap } from "lucide-react";

// Marketing nav — see Document 03, section 3.1.
export default function Navbar() {
  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-8">
      <nav className="flex items-center justify-between py-4 sm:py-6 gap-2">
        <Link href="/" className="flex items-center gap-1.5 sm:gap-2.5 font-display font-bold text-base sm:text-lg text-ink shrink-0">
          <span className="w-7 h-7 sm:w-[30px] sm:h-[30px] rounded-lg bg-ink flex items-center justify-center shrink-0">
            <GraduationCap size={14} className="text-white" />
          </span>
          <span className="hidden sm:inline">NextLevel Hub</span>
        </Link>
        <div className="hidden md:flex gap-9 text-sm font-medium text-ink/65">
          <Link href="/opportunities" className="hover:text-ink">Opportunities</Link>
          <Link href="/how-it-works" className="hover:text-ink">How it works</Link>
          <Link href="/for-recruiters" className="hover:text-ink">For Recruiters</Link>
          <Link href="/pricing" className="hover:text-ink">Pricing</Link>
        </div>
        <div className="flex items-center gap-2.5 sm:gap-5 text-xs sm:text-sm font-semibold shrink-0">
          <Link href="/login" className="text-ink whitespace-nowrap">Log in</Link>
          <Link
            href="/signup"
            className="bg-gold text-ink px-3.5 py-2 sm:px-[22px] sm:py-3 rounded-xl hover:-translate-y-px hover:shadow-[0_8px_20px_-8px_rgba(240,162,2,0.6)] transition whitespace-nowrap"
          >
            Get started
          </Link>
        </div>
      </nav>
    </div>
  );
}
