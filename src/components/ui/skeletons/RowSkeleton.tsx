import Skeleton from "./Skeleton";

// Mirrors OpportunityCard's row shape (left image box, middle title/org/tags,
// right meta panel) — used for applications, saved items, and other list
// views built from the same horizontal-card pattern.
function RowSkeleton() {
  return (
    <div className="flex flex-col sm:flex-row bg-white border border-line rounded-2xl mb-3.5 overflow-hidden">
      <Skeleton className="w-full aspect-[16/9] sm:aspect-auto sm:w-[220px] sm:h-auto flex-shrink-0 rounded-none" />
      <div className="flex-1 p-5 min-w-0">
        <Skeleton className="h-4 w-3/4 mb-2.5" />
        <Skeleton className="h-3 w-1/3 mb-3" />
        <div className="flex gap-1.5">
          <Skeleton className="h-5 w-16 rounded-md" />
          <Skeleton className="h-5 w-16 rounded-md" />
        </div>
      </div>
      <div className="w-full sm:w-[170px] flex-shrink-0 bg-muted/50 p-4 flex sm:flex-col justify-between gap-3">
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-8 w-16" />
      </div>
    </div>
  );
}

export default function RowSkeletonList({ count = 5 }: { count?: number }) {
  return (
    <div>
      {Array.from({ length: count }).map((_, i) => (
        <RowSkeleton key={i} />
      ))}
    </div>
  );
}
