"use client";
import { useState } from "react";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

// Wraps Sidebar + Topbar with mobile drawer behavior. Previously the shell
// was a fixed `grid-cols-[236px_1fr]` with no mobile handling at all — on a
// ~375px phone that reserved 236px for the sidebar no matter what, squeezing
// everything else (topbar, page content) into the remaining ~140px. This
// makes the sidebar an off-canvas drawer below the md breakpoint instead,
// static/always-visible at md and up exactly as before.
export default function AppShellClient({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="md:grid md:grid-cols-[236px_1fr] min-h-dvh">
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={`fixed md:static inset-y-0 left-0 z-50 w-[236px] md:bg-ink transition-transform duration-200 md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Sidebar onNavigate={() => setMobileOpen(false)} />
      </div>

      <div className="min-w-0">
        <Topbar onMenuClick={() => setMobileOpen(true)} />
        <main className="px-4 pb-4 pt-2 sm:px-9 sm:pb-9 sm:pt-3">{children}</main>
      </div>
    </div>
  );
}
