"use client";
import { useState } from "react";
import { Menu } from "lucide-react";
import AdminSidebar from "./AdminSidebar";
import type { AdminRole } from "@/lib/admin-roles";

// Same off-canvas-drawer treatment as AppShellClient, for the admin panel —
// it had the identical `grid-cols-[220px_1fr]`-with-no-mobile-fallback issue.
export default function AdminShellClient({ role, children }: { role: AdminRole; children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="md:grid md:grid-cols-[220px_1fr] min-h-dvh bg-paper">
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={`fixed md:static inset-y-0 left-0 z-50 w-[220px] md:bg-ink transition-transform duration-200 md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <AdminSidebar role={role} onNavigate={() => setMobileOpen(false)} />
      </div>

      <div className="min-w-0">
        <button
          onClick={() => setMobileOpen(true)}
          className="md:hidden flex items-center gap-2 px-4 py-3 text-ink font-semibold text-sm border-b border-line"
        >
          <Menu size={18} /> Menu
        </button>
        <main className="p-4 sm:p-9">{children}</main>
      </div>
    </div>
  );
}
