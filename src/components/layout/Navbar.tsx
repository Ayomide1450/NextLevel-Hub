"use client";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { GraduationCap } from "lucide-react";

// Marketing nav — see Document 03, section 3.1.
//
// Session-aware so a signed-in visitor lands here (e.g. via the logged-in
// Sidebar's Help Center link, which points at the public /support page) sees
// a way back to their own dashboard instead of "Log in" — which used to make
// it look like they'd been signed out, even though the session was still
// fully intact underneath. Client component (not `auth()` from lib/prisma)
// specifically so this can keep being imported directly by "use client"
// pages like /contact and /support, which a server component can't be.
export default function Navbar() {
  const { data: session, status } = useSession();
  const isAuthed = status === "authenticated";
  const accountType = session?.user?.accountType;
  const role = session?.user?.role;
  const dashboardHref = accountType === "admin" ? "/admin" : role === "RECRUITER" ? "/recruiter/dashboard" : "/app/dashboard";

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
          {isAuthed ? (
            <Link
              href={dashboardHref}
              className="bg-gold text-ink px-3.5 py-2 sm:px-[22px] sm:py-3 rounded-xl hover:-translate-y-px hover:shadow-[0_8px_20px_-8px_rgba(240,162,2,0.6)] transition whitespace-nowrap"
            >
              Go to Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-ink whitespace-nowrap">Log in</Link>
              <Link
                href="/signup"
                className="bg-gold text-ink px-3.5 py-2 sm:px-[22px] sm:py-3 rounded-xl hover:-translate-y-px hover:shadow-[0_8px_20px_-8px_rgba(240,162,2,0.6)] transition whitespace-nowrap"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </nav>
    </div>
  );
}
