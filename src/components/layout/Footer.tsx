import Link from "next/link";
import { GraduationCap } from "lucide-react";

const columns = [
  {
    title: "Product",
    links: [
      { label: "Opportunities", href: "/opportunities" },
      { label: "AI Resume Review", href: "/how-it-works" },
      { label: "Cover Letters", href: "/how-it-works" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Careers", href: "/careers" },
      { label: "For Recruiters", href: "/for-recruiters" },
      { label: "Support", href: "/support" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Cookie Policy", href: "/cookies" },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="max-w-[1320px] mx-auto px-4 sm:px-8 pt-12 sm:pt-16 pb-10">
      <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr_1fr_1fr] gap-8 pb-10 border-b border-line mb-6">
        <div>
          <div className="flex items-center gap-2.5 font-display font-bold text-lg text-ink">
            <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
              <GraduationCap size={16} className="text-white" />
            </span>
            NextLevel Hub
          </div>
          <p className="text-sm text-ink/65 mt-3.5 max-w-[220px]">
            Discover, prepare for, and win the opportunity that moves you forward.
          </p>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <h3 className="font-mono text-[11px] uppercase tracking-wider text-ink/65 mb-3.5">{col.title}</h3>
            <ul className="space-y-2.5">
              {col.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="text-sm text-ink/65 hover:text-ink">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row gap-2 sm:justify-between font-mono text-[11px] sm:text-xs text-ink/65 text-center sm:text-left">
        <span>© 2026 NEXTLEVEL HUB</span>
        <span>MADE FOR THOSE GOING SOMEWHERE</span>
      </div>
    </footer>
  );
}
