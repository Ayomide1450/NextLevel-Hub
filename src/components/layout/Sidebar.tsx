"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutGrid,
  Search,
  Bookmark,
  CheckCircle2,
  FileText,
  Mail,
  MessageCircle,
  BookOpen,
  Settings,
  GraduationCap,
  HelpCircle,
  Mic,
  LogOut,
} from "lucide-react";

const groups = [
  {
    items: [
      { href: "/app/dashboard", label: "Dashboard", icon: LayoutGrid },
      { href: "/app/opportunities", label: "Opportunities", icon: Search },
      { href: "/app/saved", label: "Saved", icon: Bookmark },
      { href: "/app/saved-searches", label: "Saved Searches", icon: Search },
      { href: "/app/applications", label: "Applications", icon: CheckCircle2 },
    ],
  },
  {
    items: [
      { href: "/app/resume", label: "Resume Studio", icon: FileText },
      { href: "/app/cover-letters", label: "Cover Letters", icon: Mail },
      { href: "/app/coach", label: "AI Coach", icon: MessageCircle },
      { href: "/app/interviews", label: "AI Voice Interview", icon: Mic },
      { href: "/app/learning", label: "Learning Hub", icon: BookOpen },
    ],
  },
  {
    items: [
      { href: "/support", label: "Help Center", icon: HelpCircle },
      { href: "/app/settings", label: "Settings", icon: Settings },
    ],
  },
];

export default function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const [usage, setUsage] = useState<{
    role: string;
    isPremium: boolean;
    coach: { used: number; limit: number };
    resume: { used: number; limit: number };
    coverLetter: { used: number; limit: number };
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadUsage(attempt = 0) {
      try {
        const res = await fetch("/api/usage");
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (!cancelled) setUsage(data);
      } catch {
        // Transient DB hiccups (e.g. a paused Supabase project waking up) shouldn't
        // make the whole widget vanish — retry once after a short delay before giving up.
        if (attempt === 0 && !cancelled) setTimeout(() => loadUsage(1), 3000);
      }
    }
    loadUsage();
    return () => { cancelled = true; };
  }, []);

  const isFree = usage ? !usage.isPremium : false;

  return (
    <aside className="bg-ink text-white p-5 flex flex-col h-dvh sticky top-0 overflow-y-auto">
      <Link href="/app/dashboard" onClick={onNavigate} className="flex items-center gap-2.5 font-display font-bold text-lg mb-9 px-2">
        <span className="w-[30px] h-[30px] rounded-lg bg-gold flex items-center justify-center">
          <GraduationCap size={16} className="text-ink" />
        </span>
        NextLevel
      </Link>

      {groups.map((group, i) => (
        <div key={i} className="mb-4">
          {group.items.map((item) => {
            const active = pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium mb-0.5 ${
                  active ? "bg-white/10 text-white" : "text-white/60 hover:text-white"
                }`}
              >
                <item.icon size={17} className={active ? "text-gold" : ""} />
                {item.label}
              </Link>
            );
          })}
          {i < groups.length - 1 && <div className="h-px bg-white/10 my-4 mx-1" />}
        </div>
      ))}

      <div className="mt-auto">
        {isFree && usage && (
          <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
            <div className="font-mono text-[11px] uppercase tracking-wide text-gold">Free plan</div>
            <p className="text-[12.5px] text-white/60 my-2.5 leading-relaxed">
              {usage.coach.used}/{usage.coach.limit} AI messages · {usage.resume.used}/{usage.resume.limit} Resume
              Studio · {usage.coverLetter.used}/{usage.coverLetter.limit} cover letter today.
            </p>
            <Link
              href="/app/upgrade"
              onClick={onNavigate}
              className="block w-full text-center bg-gold text-ink font-semibold text-sm py-2.5 rounded-lg"
            >
              Upgrade
            </Link>
          </div>
        )}
        <div className="h-px bg-white/10 mb-2 mx-1" />
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            signOut({ callbackUrl: "/" });
          }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium w-full text-left text-white/50 hover:text-coral hover:bg-white/5 transition-colors"
        >
          <LogOut size={17} />
          Log Out
        </button>
      </div>
    </aside>
  );
}
