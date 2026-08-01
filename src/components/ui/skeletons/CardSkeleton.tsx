import Skeleton from "./Skeleton";

// Mirrors OpportunityGridCard's shape (big top image, title, org line, a
// pill + closing-date row) so the swap from skeleton to real content has no
// layout shift — same border/radius/padding as the real card.
function CardSkeleton() {
  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden">
      <Skeleton className="w-full aspect-[16/9] rounded-none" />
      <div className="p-5">
        <Skeleton className="h-4 w-4/5 mb-2.5" />
        <Skeleton className="h-3 w-2/5 mb-4" />
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-20 rounded-md" />
          <Skeleton className="h-3 w-24 rounded-md" />
        </div>
      </div>
    </div>
  );
}

export default function CardSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
      {Array.from({ length: count }).map((_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
}
