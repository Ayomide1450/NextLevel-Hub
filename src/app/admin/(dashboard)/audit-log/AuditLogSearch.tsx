"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export default function AuditLogSearch() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") || "");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (q) params.set("q", q);
    else params.delete("q");
    router.push(`?${params.toString()}`);
  }

  return (
    <form onSubmit={handleSubmit} className="relative mb-4 max-w-md">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by admin, action, or target..."
        className="w-full border-[1.5px] border-line-2 rounded-xl pl-9 pr-3 py-2.5 text-sm"
      />
    </form>
  );
}
