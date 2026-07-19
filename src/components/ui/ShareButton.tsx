"use client";
import { useState } from "react";
import { Share2, Check } from "lucide-react";

export default function ShareButton({ opportunityId, title }: { opportunityId: string; title: string }) {
  const [copied, setCopied] = useState(false);

  async function handleShare() {
    const url = typeof window !== "undefined" ? window.location.href : "";
    fetch(`/api/opportunities/${opportunityId}/share`, { method: "POST" }).catch(() => {});

    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // user cancelled the native share sheet — fall through to copy-link
      }
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      onClick={handleShare}
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink/60 hover:text-ink border border-line-2 rounded-lg px-3 py-2 transition-colors"
    >
      {copied ? <Check size={13} className="text-teal" /> : <Share2 size={13} />}
      {copied ? "Link copied" : "Share"}
    </button>
  );
}
