"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

export default function ResolveErrorButton({ id }: { id: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleResolve(e: React.MouseEvent) {
    e.preventDefault(); // don't toggle the <details> open/closed
    e.stopPropagation();
    setLoading(true);
    await fetch(`/api/admin/error-log/${id}/resolve`, { method: "POST" });
    setLoading(false);
    router.refresh();
  }

  return (
    <button
      onClick={handleResolve}
      disabled={loading}
      className="flex items-center gap-1 text-[11px] font-semibold text-teal hover:text-teal-light disabled:opacity-50"
    >
      <CheckCircle2 size={12} /> {loading ? "..." : "Mark resolved"}
    </button>
  );
}
