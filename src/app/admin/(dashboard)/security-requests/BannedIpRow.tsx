"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";

export default function BannedIpRow({ ip, reason, bannedAt, expiresAt }: { ip: string; reason: string; bannedAt: string; expiresAt: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleUnban() {
    setLoading(true);
    const res = await fetch("/api/admin/banned-ips/unban", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ip }),
    });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't unban this IP — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 flex justify-between items-start">
      <div>
        <h3 className="font-mono font-semibold text-ink text-sm">{ip}</h3>
        <p className="text-xs text-ink/65 mt-1">{reason}</p>
        <p className="text-xs text-ink/50 mt-1">Banned {formatDateTime(bannedAt)} · expires {formatDateTime(expiresAt)}</p>
      </div>
      <button onClick={handleUnban} disabled={loading} className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60 shrink-0">
        Unban
      </button>
    </div>
  );
}
