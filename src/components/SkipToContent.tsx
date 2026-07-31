"use client";

// A single instance in the root layout covers every route (public marketing
// pages, /app, /admin, /recruiter) without needing an `id="main-content"` on
// every page's <main> — those are scattered across 18+ files. Instead this
// just finds the page's <main> at click time, makes it focusable, and moves
// focus there, which is what a skip link is actually for (letting keyboard
// users bypass the nav) regardless of whether the element has an id.
export default function SkipToContent() {
  function handleSkip(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    const main = document.querySelector("main");
    if (!main) return;
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    main.focus();
    main.scrollIntoView();
  }

  return (
    <a
      href="#main-content"
      onClick={handleSkip}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-ink focus:text-white focus:px-4 focus:py-2.5 focus:rounded-xl focus:text-sm focus:font-semibold"
    >
      Skip to content
    </a>
  );
}
