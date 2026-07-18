"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Search } from "lucide-react";

/**
 * Updates the URL's `q` param as the person types — no Enter needed. Debounced
 * (400ms) so it doesn't fire a server request on every keystroke, just once
 * typing pauses. Lives only on the opportunities page itself, not globally —
 * a persistent "search opportunities" box made no sense on pages like
 * Settings or the Resume Studio.
 */
export default function LiveSearchInput({ placeholder = "Search opportunities..." }: { placeholder?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(searchParams.get("q") ?? "");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (value.trim()) params.set("q", value.trim());
      else params.delete("q");
      router.push(`${pathname}?${params.toString()}`, { scroll: false });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="flex items-center gap-2.5 bg-white border-[1.5px] border-line rounded-xl px-3.5 py-2.5 w-full max-w-[360px]">
      <Search size={16} className="text-ink/50 shrink-0" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className="border-none outline-none flex-1 bg-transparent text-sm"
      />
    </div>
  );
}
