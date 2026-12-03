"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { LayoutGrid, FilePlus, ListChecks, Users, Search, Bookmark, Settings, BarChart3, Bell, LogOut, Video, UserPlus, ClipboardCheck } from "lucide-react";

// Grouped by what the recruiter is DOING, because thirteen flat items gave a
// new recruiter no way to tell "Candidates", "Search Candidates" and "Talent
// Pool" apart — three entries that read as synonyms until you've clicked all
// three. The groups are the actual pipeline: advertise a role, screen who
// turns up, go find people yourself, then the workspace.
//
// Ordering within a group still carries meaning:
//  - AI Interviews sits next to Candidates rather than under Listings because
//    an invite is not attached to a posting at all (the company may have
//    sourced the candidate on LinkedIn), so grouping it with listings would
//    imply a relationship that doesn't exist.
//  - Assessments sits directly below AI Interviews because it is the next
//    stage of the same pipeline — both hang off InterviewInvite.
const groups: {
  label: string | null;
  items: { href: string; label: string; icon: typeof LayoutGrid; exact?: boolean }[];
}[] = [
  {
    label: null,
    items: [{ href: "/recruiter/dashboard", label: "Dashboard", icon: LayoutGrid, exact: true }],
  },
  {
    label: "Hiring",
    items: [
      { href: "/recruiter/post-job", label: "Post a Job", icon: FilePlus },
      { href: "/recruiter/listings", label: "My Listings", icon: ListChecks },
    ],
  },
  {
    label: "Screening",
    items: [
      { href: "/recruiter/candidates", label: "Candidates", icon: Users },
      { href: "/recruiter/interview-invites", label: "AI Interviews", icon: Video },
      { href: "/recruiter/assessments", label: "Assessments", icon: ClipboardCheck },
    ],
  },
  {
    label: "Sourcing",
    items: [
      { href: "/recruiter/search", label: "Search Candidates", icon: Search },
      { href: "/recruiter/talent-pool", label: "Talent Pool", icon: Bookmark },
    ],
  },
  {
    label: "Workspace",
    items: [
      // Here rather than under Screening because sharing candidate results is
      // the reason a recruiter adds a teammate at all, but adding one is an
      // account action, not a step in reviewing anybody.
      { href: "/recruiter/team", label: "Team", icon: UserPlus },
      { href: "/recruiter/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/recruiter/notifications", label: "Notifications", icon: Bell },
      { href: "/recruiter/settings", label: "Settings", icon: Settings },
    ],
  },
];

export default function RecruiterSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <aside className="bg-ink text-white p-5 flex flex-col h-dvh sticky top-0 overflow-hidden">
      <Link href="/recruiter/dashboard" onClick={onNavigate} className="flex items-center gap-2.5 font-display font-bold text-lg mb-1 px-2">
        NextLevel
      </Link>
      <div className="font-mono text-[11px] uppercase tracking-wide text-gold px-2 mb-7">Recruiter</div>

      <nav className="flex-1 overflow-y-auto min-h-0">
        {groups.map((group, i) => (
          <div key={group.label ?? "root"} className={i === 0 ? "" : "mt-5"}>
            {group.label && (
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/35 px-3 mb-1.5">
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              const active = item.exact ? pathname === item.href : pathname?.startsWith(item.href);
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
          </div>
        ))}
      </nav>

      <button
        onClick={() => signOut({ callbackUrl: "/recruiter/login" })}
        className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-white/50 hover:text-coral w-full border-t border-white/10 pt-4 mt-4"
      >
        <LogOut size={16} />
        Log out
      </button>
    </aside>
  );
}
