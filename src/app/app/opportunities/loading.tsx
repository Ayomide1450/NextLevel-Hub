import CardSkeletonGrid from "@/components/ui/skeletons/CardSkeleton";

export default function Loading() {
  return (
    <div>
      <div className="h-7 w-56 bg-muted animate-pulse rounded-md mb-2" />
      <div className="h-4 w-72 bg-muted animate-pulse rounded-md mb-6" />
      <CardSkeletonGrid count={9} />
    </div>
  );
}
