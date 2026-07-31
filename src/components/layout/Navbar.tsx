"use client";
import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { GraduationCap, Menu, X } from "lucide-react";

// Marketing nav — see Document 03, section 3.1.
//
// Session-aware so a signed-in visitor lands here (e.g. via the logged-in
// Sidebar's Help Center link, which points at the public /support page) sees
// a way back to their own dashboard instead of "Log in" — which used to make
// it look like they'd been signed out, even though the session was still
// fully intact underneath. Client component (not `auth()` from lib/prisma)
// specifically so this can keep being imported directly by "use client"
// pages like /contact and /support, which a server component can't be.
const NAV_LINKS = [
  { href: "/opportunities", label: "Opportunities" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/for-recruiters", label: "For Recruiters" },
  { href: "/pricing", label: "Pricing" },
];

export default function Navbar() {
  const { data: session, status } = useSession();
  const isAuthed = status === "authenticated";
  const accountType = session?.user?.accountType;
  const role = session?.user?.role;
  const dashboardHref = accountType === "admin" ? "/admin" : role === "RECRUITER" ? "/recruiter/dashboard" : "/app/dashboard";
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-8 relative">
      <nav className="flex items-center justify-between py-4 sm:py-6 gap-2">
        <Link href="/" className="flex items-center gap-1.5 sm:gap-2.5 font-display font-bold text-base sm:text-lg text-ink shrink-0">
          <span className="w-7 h-7 sm:w-[30px] sm:h-[30px] rounded-lg bg-ink flex items-center justify-center shrink-0">
            <GraduationCap size={14} className="text-white" />
          </span>
          <span className="hidden sm:inline">NextLevel Hub</span>
        </Link>
        <div className="hidden md:flex gap-9 text-sm font-medium text-ink/65">
          {NAV_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-ink">{link.label}</Link>
          ))}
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
          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="md:hidden text-ink"
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </nav>
      {mobileOpen && (
        <div
          id="mobile-nav-menu"
          className="md:hidden absolute left-4 right-4 top-full mb-4 bg-white border border-line rounded-2xl shadow-lg z-50 flex flex-col py-2"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className="px-5 py-3 text-sm font-medium text-ink/75 hover:text-ink hover:bg-muted/50"
            >
              {link.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
