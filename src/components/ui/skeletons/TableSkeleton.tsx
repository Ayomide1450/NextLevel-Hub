import Skeleton from "./Skeleton";

// Generic admin-table shape (header bar + N body rows of cells) — matches
// the bg-white/border-line/rounded-2xl table wrapper used throughout /admin.
export default function TableSkeleton({ rows = 8, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden">
      <div className="bg-muted px-4 py-3 flex gap-6">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-2.5 w-16" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="px-4 py-3 flex gap-6 border-t border-line">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className="h-3 w-20" />
          ))}
        </div>
      ))}
    </div>
  );
}
