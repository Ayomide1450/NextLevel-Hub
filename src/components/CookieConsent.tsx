"use client";
import { useState, useEffect } from "react";
import Link from "next/link";

const STORAGE_KEY = "nlh_cookie_consent";

export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
  }, []);

  function accept() {
    localStorage.setItem(STORAGE_KEY, "accepted");
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-[110] bg-ink text-white p-4 flex flex-col sm:flex-row items-center gap-3 justify-between">
      <p className="text-xs text-white/70 max-w-2xl">
        We use essential cookies to keep you logged in and recognize your device — no advertising or tracking cookies.{" "}
        <Link href="/cookies" className="underline font-semibold text-white">Learn more</Link>
      </p>
      <button onClick={accept} className="bg-gold text-ink text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap">
        Got it
      </button>
    </div>
  );
}
