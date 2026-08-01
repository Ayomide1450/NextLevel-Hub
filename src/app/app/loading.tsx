import StatTileSkeletonRow from "@/components/ui/skeletons/StatTileSkeleton";
import RowSkeletonList from "@/components/ui/skeletons/RowSkeleton";

// Dashboard-shaped — this is the fallback for any /app/* route that doesn't
// define its own more specific loading.tsx (see app/opportunities and
// app/applications), and the dashboard is by far the most-visited of those.
export default function Loading() {
  return (
    <div>
      <div className="h-7 w-64 bg-muted animate-pulse rounded-md mb-2" />
      <div className="h-4 w-48 bg-muted animate-pulse rounded-md mb-6" />
      <div className="h-20 bg-muted animate-pulse rounded-2xl mb-7" />
      <div className="mb-7">
        <StatTileSkeletonRow />
      </div>
      <RowSkeletonList count={3} />
    </div>
  );
}
