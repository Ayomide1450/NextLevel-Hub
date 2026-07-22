"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export default function ContactMessagesToolbar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") || "");

  function updateParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete("page"); // any filter change resets to page 1
    router.push(`?${params.toString()}`);
  }

  return (
    <div className="flex flex-col sm:flex-row gap-2.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateParam("q", q);
        }}
        className="relative flex-1"
      >
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, email, subject, message..."
          className="w-full border-[1.5px] border-line-2 rounded-xl pl-9 pr-3 py-2.5 text-sm"
        />
      </form>

      <select
        value={searchParams.get("status") || ""}
        onChange={(e) => updateParam("status", e.target.value)}
        className="border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
      >
        <option value="">All statuses</option>
        <option value="OPEN">Open</option>
        <option value="PENDING">Pending</option>
        <option value="RESOLVED">Resolved</option>
        <option value="ARCHIVED">Archived</option>
      </select>

      <select
        value={searchParams.get("category") || ""}
        onChange={(e) => updateParam("category", e.target.value)}
        className="border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
      >
        <option value="">All categories</option>
        <option value="GENERAL">General</option>
        <option value="ACCOUNT">Account</option>
        <option value="BUG">Bug</option>
        <option value="PAYMENT">Payment</option>
        <option value="PARTNERSHIP">Partnership</option>
      </select>

      <select
        value={searchParams.get("sort") || "newest"}
        onChange={(e) => updateParam("sort", e.target.value)}
        className="border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
      >
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
      </select>
    </div>
  );
}
