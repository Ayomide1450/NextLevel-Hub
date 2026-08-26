"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutGrid,
  Briefcase,
  Radar,
  Inbox,
  Users,
  Megaphone,
  Mail,
  MessageCircle,
  MessageSquareText,
  Flag,
  BadgeCheck,
  KeyRound,
  Send,
  BarChart3,
  Activity,
  ShieldCheck,
  Trash2,
  FileClock,
  ShieldAlert,
  LogOut,
  Sparkles,
  CreditCard,
  Settings,
  Video,
  History,
  UserRound,
} from "lucide-react";
import { hasAdminRank, type AdminRole } from "@/lib/admin-roles";

const ROLE_LABEL: Record<AdminRole, string> = {
  STAFF: "Staff",
  MANAGER: "Manager",
  MASTER: "Master Admin",
  WEB_MASTER: "Web Master",
};

export default function AdminSidebar({
  role,
  onNavigate,
  waitingCount = 0,
  teamChatUnread = 0,
}: {
  role: AdminRole;
  onNavigate?: () => void;
  waitingCount?: number;
  teamChatUnread?: number;
}) {
  const pathname = usePathname();

  const items = [
    { href: "/admin", label: "Overview", icon: LayoutGrid, exact: true, minRank: "STAFF" as AdminRole },
    { href: "/admin/opportunities", label: "Opportunities", icon: Briefcase, minRank: "STAFF" as AdminRole },
    { href: "/admin/ai-suggestions", label: "AI Suggestions", icon: Sparkles, minRank: "STAFF" as AdminRole },
    { href: "/admin/opportunity-sources", label: "Opportunity Sources", icon: Radar, minRank: "MANAGER" as AdminRole },
    { href: "/admin/crawler-monitoring", label: "Crawler Monitoring", icon: Activity, minRank: "MANAGER" as AdminRole },
    { href: "/admin/submissions", label: "Submissions", icon: Inbox, minRank: "STAFF" as AdminRole },
    { href: "/admin/deletion-requests", label: "Deletion Requests", icon: Trash2, minRank: "MANAGER" as AdminRole },
    { href: "/admin/audit-log", label: "Audit Log", icon: FileClock, minRank: "MANAGER" as AdminRole },
    { href: "/admin/user-activity", label: "User Activity", icon: History, minRank: "MANAGER" as AdminRole },
    { href: "/admin/ops", label: "Operations", icon: Activity, minRank: "MANAGER" as AdminRole },
    { href: "/admin/security-requests", label: "Security Requests", icon: ShieldAlert, minRank: "MASTER" as AdminRole },
    { href: "/admin/users", label: "Customers", icon: Users, minRank: "MANAGER" as AdminRole },
    { href: "/admin/admins", label: "Admins", icon: ShieldCheck, minRank: "MASTER" as AdminRole },
    { href: "/admin/announcements", label: "Announcements", icon: Megaphone, minRank: "STAFF" as AdminRole },
    { href: "/admin/contact-messages", label: "Contact Messages", icon: Mail, minRank: "STAFF" as AdminRole },
    { href: "/admin/opportunity-reports", label: "Reported Listings", icon: Flag, minRank: "STAFF" as AdminRole },
    { href: "/admin/company-verifications", label: "Company Verifications", icon: BadgeCheck, minRank: "MANAGER" as AdminRole },
    { href: "/admin/2fa", label: "Two-Factor Auth", icon: KeyRound, minRank: "STAFF" as AdminRole },
    { href: "/admin/live-chat", label: "Live Chat", icon: MessageCircle, minRank: "STAFF" as AdminRole },
    { href: "/admin/team-chat", label: "Team Chat", icon: MessageSquareText, minRank: "STAFF" as AdminRole },
    { href: "/admin/campaigns", label: "Campaigns", icon: Send, minRank: "STAFF" as AdminRole },
    { href: "/admin/reports", label: "Reports", icon: BarChart3, minRank: "MANAGER" as AdminRole },
    { href: "/admin/payments", label: "Payments", icon: CreditCard, minRank: "MANAGER" as AdminRole },
    { href: "/admin/session-replays", label: "Session Replays", icon: Video, minRank: "MASTER" as AdminRole },
    { href: "/admin/settings", label: "Site Settings", icon: Settings, minRank: "MASTER" as AdminRole },
  ];

  return (
    <aside className="bg-ink text-white p-5 flex flex-col h-dvh sticky top-0 overflow-hidden">
      <div className="flex items-center gap-2.5 font-display font-bold text-lg mb-1 px-2">
        NextLevel
      </div>
      <div className="flex items-center gap-1.5 px-2 mb-7">
        <span className="font-mono text-[11px] uppercase tracking-wide text-gold">Admin</span>
        <span className="text-[10px] text-white/40">·</span>
        <span className="text-[11px] text-white/50">{ROLE_LABEL[role]}</span>
      </div>

      <nav className="flex-1 overflow-y-auto min-h-0">
        {items
          .filter((item) => hasAdminRank(role, item.minRank))
          .map((item) => {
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
                {item.href === "/admin/live-chat" && waitingCount > 0 && (
                  <span className="ml-auto bg-gold text-ink text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                    {waitingCount}
                  </span>
                )}
                {item.href === "/admin/team-chat" && teamChatUnread > 0 && (
                  <span className="ml-auto bg-teal text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                    {teamChatUnread > 9 ? "9+" : teamChatUnread}
                  </span>
                )}
              </Link>
            );
          })}
      </nav>

      <div className="border-t border-white/10 pt-4 mt-4">
        <Link
          href="/admin/profile"
          onClick={onNavigate}
          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium mb-0.5 ${
            pathname === "/admin/profile" ? "bg-white/10 text-white" : "text-white/60 hover:text-white"
          }`}
        >
          <UserRound size={16} />
          My Profile
        </Link>
        <button
          onClick={() => signOut({ callbackUrl: "/admin/login" })}
          className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-white/50 hover:text-coral"
        >
          <LogOut size={16} />
          Log out
        </button>
      </div>
    </aside>
  );
}
