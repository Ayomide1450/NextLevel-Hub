"use client";
import { useRouter, useSearchParams } from "next/navigation";

export default function Pagination({ currentPage, totalPages }: { currentPage: number; totalPages: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  if (totalPages <= 1) return null;

  function goTo(page: number) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(page));
    router.push(`?${params.toString()}`);
  }

  return (
    <div className="flex items-center justify-center gap-3 mt-6">
      <button
        onClick={() => goTo(currentPage - 1)}
        disabled={currentPage <= 1}
        className="text-xs font-semibold text-ink/65 disabled:opacity-30 px-3 py-1.5 border border-line-2 rounded-lg"
      >
        Previous
      </button>
      <span className="text-xs text-ink/50 font-mono">Page {currentPage} of {totalPages}</span>
      <button
        onClick={() => goTo(currentPage + 1)}
        disabled={currentPage >= totalPages}
        className="text-xs font-semibold text-ink/65 disabled:opacity-30 px-3 py-1.5 border border-line-2 rounded-lg"
      >
        Next
      </button>
    </div>
  );
}
