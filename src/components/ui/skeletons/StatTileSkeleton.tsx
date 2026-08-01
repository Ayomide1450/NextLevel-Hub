import Skeleton from "./Skeleton";

// Mirrors StatCard's shape (uppercase label line, big number line) — used
// for the dashboard's stat-tile row.
function StatTileSkeleton() {
  return (
    <div className="bg-white border border-line rounded-2xl px-5 py-4">
      <Skeleton className="h-2.5 w-16 mb-3" />
      <Skeleton className="h-7 w-10" />
    </div>
  );
}

export default function StatTileSkeletonRow({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <StatTileSkeleton key={i} />
      ))}
    </div>
  );
}
