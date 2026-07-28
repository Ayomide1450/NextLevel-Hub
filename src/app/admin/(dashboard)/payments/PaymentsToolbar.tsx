"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export default function PaymentsToolbar() {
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
          placeholder="Search by user email or payment reference..."
          className="w-full border-[1.5px] border-line-2 rounded-xl pl-9 pr-3 py-2.5 text-sm"
        />
      </form>

      <select
        value={searchParams.get("status") || ""}
        onChange={(e) => updateParam("status", e.target.value)}
        className="border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
      >
        <option value="">All statuses</option>
        <option value="SUCCESS">Success</option>
        <option value="PENDING">Pending</option>
        <option value="FAILED">Failed</option>
      </select>

      <select
        value={searchParams.get("provider") || ""}
        onChange={(e) => updateParam("provider", e.target.value)}
        className="border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
      >
        <option value="">All providers</option>
        <option value="PAYSTACK">Paystack</option>
        <option value="NOWPAYMENTS">NOWPayments</option>
        <option value="DODO">Dodo</option>
      </select>
    </div>
  );
}
