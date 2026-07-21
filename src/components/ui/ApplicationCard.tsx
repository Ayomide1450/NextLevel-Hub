"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const statuses = ["INTERESTED", "PREPARING", "APPLIED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];

export default function ApplicationCard({
  id,
  name,
  org,
  status,
  applicationMethod,
}: {
  id: string;
  name: string;
  org: string;
  status: string;
  applicationMethod: string;
}) {
  const router = useRouter();
  const [updating, setUpdating] = useState(false);
  const isInternal = applicationMethod === "INTERNAL";

  async function updateStatus(newStatus: string) {
    setUpdating(true);
    await fetch(`/api/applications/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    });
    router.refresh();
    setUpdating(false);
  }

  return (
    <div className="bg-white border border-line rounded-xl p-3 mb-2.5 shadow-sm">
      <Link href={`/app/applications/${id}`} className="text-[13px] font-semibold text-ink leading-snug block mb-1">{name}</Link>
      <div className="text-[11px] text-ink/50 mb-2">{org}</div>
      {isInternal ? (
        <div className="w-full text-[11px] font-mono border border-line rounded-md px-1.5 py-1 bg-muted text-ink/70">
          {status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ")}
        </div>
      ) : (
        <select
          value={status}
          disabled={updating}
          onChange={(e) => updateStatus(e.target.value)}
          className="w-full text-[11px] font-mono border border-line rounded-md px-1.5 py-1 bg-muted"
        >
          {statuses.map((s) => (
            <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>
          ))}
        </select>
      )}
    </div>
  );
}
