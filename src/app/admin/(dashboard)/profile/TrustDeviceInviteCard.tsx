"use client";
import { useState } from "react";
import { Link2, Copy, Check } from "lucide-react";

// Self-service half of the /admin/login invite gate (see that page's own
// comment for the full mechanism) — lets any admin pre-authorize their next
// device without needing a Master Admin to hand them a link, from a device
// they're already signed in on right now.
export default function TrustDeviceInviteCard() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setLoading(true);
    setError("");
    setCopied(false);
    try {
      const res = await fetch("/api/admin/invite/self", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Couldn't generate a link — try again.");
      } else {
        setUrl(data.url);
      }
    } catch {
      setError("Couldn't generate a link — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mt-6">
      <div className="flex items-center gap-2.5 mb-2">
        <Link2 size={16} className="text-ink/50" />
        <h3 className="font-display text-base text-ink font-semibold">Trust a new device</h3>
      </div>
      <p className="text-sm text-ink/65 mb-4">
        Signing in from a new phone or browser requires an invite link the first time — this generates one for
        your own account. It expires in 7 days and works once.
      </p>
      {!url ? (
        <button
          onClick={generate}
          disabled={loading}
          className="bg-ink text-white text-sm font-semibold px-4 py-2.5 rounded-lg disabled:opacity-60"
        >
          {loading ? "Generating..." : "Generate invite link"}
        </button>
      ) : (
        <div className="flex items-center gap-2 bg-muted rounded-lg px-3.5 py-2.5">
          <code className="text-xs text-ink/75 flex-1 truncate">{url}</code>
          <button onClick={copy} aria-label="Copy link" className="shrink-0 text-ink/60 hover:text-ink">
            {copied ? <Check size={16} className="text-teal" /> : <Copy size={16} />}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-coral text-xs mt-2">{error}</p>}
    </div>
  );
}
