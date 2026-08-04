import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

// Candidate-local copy of the recruiter side's identical, fully generic
// component (src/app/recruiter/(dashboard)/applicants/[opportunityId]/Pagination.tsx)
// — duplicated rather than shared to avoid a cross-boundary import between
// the recruiter and candidate route trees for one ~50-line utility.
//
// Keyset (cursor) pagination, not offset — stays fast at any page depth
// since it's always "WHERE (updatedAt, id) < last-seen" against an indexed
// sort, never "SKIP N rows". Back-navigation works via a plain stack of
// prior cursors carried in the `prev` query param (comma-separated, empty
// string = page 1) — no server-side session/state needed, just links.
export default function Pagination({
  basePath,
  searchParams,
  currentCursor,
  nextCursor,
  hasNext,
}: {
  basePath: string;
  searchParams: URLSearchParams;
  currentCursor: string;
  nextCursor: string | null;
  hasNext: boolean;
}) {
  const prevStack = searchParams.get("prev")?.split(",").filter((v) => v !== undefined) ?? [];
  const canGoBack = prevStack.length > 0 || currentCursor !== "";

  function linkFor(cursor: string, prev: string[]) {
    const params = new URLSearchParams(searchParams.toString());
    if (cursor) params.set("cursor", cursor);
    else params.delete("cursor");
    if (prev.length > 0) params.set("prev", prev.join(","));
    else params.delete("prev");
    return `${basePath}?${params.toString()}`;
  }

  const prevHref = canGoBack
    ? linkFor(prevStack[prevStack.length - 1] ?? "", prevStack.slice(0, -1))
    : null;
  const nextHref = hasNext && nextCursor
    ? linkFor(nextCursor, [...prevStack, currentCursor])
    : null;

  if (!prevHref && !nextHref) return null;

  return (
    <div className="flex items-center justify-between mt-4">
      {prevHref ? (
        <Link href={prevHref} className="flex items-center gap-1 text-xs font-semibold text-ink/65 hover:text-ink">
          <ChevronLeft size={14} /> Previous
        </Link>
      ) : <span />}
      {nextHref ? (
        <Link href={nextHref} className="flex items-center gap-1 text-xs font-semibold text-ink/65 hover:text-ink">
          Next <ChevronRight size={14} />
        </Link>
      ) : <span />}
    </div>
  );
}
