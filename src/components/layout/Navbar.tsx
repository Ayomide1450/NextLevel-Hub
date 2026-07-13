import Link from "next/link";
import { Plane } from "lucide-react";

// Marketing nav — see Document 03, section 3.1.
export default function Navbar() {
  return (
    <div className="max-w-[1180px] mx-auto px-8">
      <nav className="flex items-center justify-between py-6">
        <Link href="/" className="flex items-center gap-2.5 font-display font-bold text-lg text-ink">
          <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
            <Plane size={16} className="text-white" />
          </span>
          NextLevel Hub
        </Link>
        <div className="hidden md:flex gap-9 text-sm font-medium text-ink/60">
          <Link href="/opportunities" className="hover:text-ink">Opportunities</Link>
          <Link href="/how-it-works" className="hover:text-ink">How it works</Link>
          <Link href="/for-recruiters" className="hover:text-ink">For Recruiters</Link>
          <Link href="/pricing" className="hover:text-ink">Pricing</Link>
        </div>
        <div className="flex items-center gap-5 text-sm font-semibold">
          <Link href="/login" className="text-ink">Log in</Link>
          <Link
            href="/signup"
            className="bg-gold text-ink px-[22px] py-3 rounded-xl hover:-translate-y-px hover:shadow-[0_8px_20px_-8px_rgba(240,162,2,0.6)] transition"
          >
            Get started
          </Link>
        </div>
      </nav>
    </div>
  );
}
