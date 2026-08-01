import RowSkeletonList from "@/components/ui/skeletons/RowSkeleton";

export default function Loading() {
  return (
    <div>
      <div className="h-7 w-56 bg-muted animate-pulse rounded-md mb-2" />
      <div className="h-4 w-72 bg-muted animate-pulse rounded-md mb-6" />
      <RowSkeletonList count={6} />
    </div>
  );
}
