import TableSkeleton from "@/components/ui/skeletons/TableSkeleton";

export default function Loading() {
  return (
    <div>
      <div className="h-7 w-52 bg-muted animate-pulse rounded-md mb-2" />
      <div className="h-4 w-64 bg-muted animate-pulse rounded-md mb-6" />
      <TableSkeleton />
    </div>
  );
}
