"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";

export default function ResolveAllButton({ source, count }: { source: string; count: number }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleResolveAll(e: React.MouseEvent) {
    e.preventDefault(); // don't toggle the group's <details> open/closed
    e.stopPropagation();
    setLoading(true);
    await fetch("/api/admin/error-log/resolve-by-source", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
    });
    setLoading(false);
    router.refresh();
  }

  return (
    <button
      onClick={handleResolveAll}
      disabled={loading}
      className="flex items-center gap-1.5 text-[11px] font-semibold text-teal hover:text-teal-light disabled:opacity-50"
    >
      <CheckCheck size={13} /> {loading ? "Resolving..." : `Resolve all ${count}`}
    </button>
  );
}
