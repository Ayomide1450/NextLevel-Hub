"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck } from "lucide-react";

export default function CompanyVerifyBadge({ userId, company, verified }: { userId: string; company: string; verified: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function toggle() {
    setLoading(true);
    const res = await fetch(`/api/admin/users/${userId}/verify-company`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verified: !verified }),
    });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Failed to update verification status.");
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      {company}
      <button
        onClick={toggle}
        disabled={loading}
        title={verified ? "Verified — click to unverify" : "Click to mark as a verified company"}
        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
          verified ? "bg-teal/10 text-teal" : "bg-muted text-ink/40 hover:text-ink/65"
        }`}
      >
        <BadgeCheck size={11} /> {verified ? "Verified" : "Unverified"}
      </button>
    </span>
  );
}
