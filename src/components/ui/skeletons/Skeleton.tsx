// Base "bone" for every shaped skeleton below — a single pulsing block.
// Kept as its own tiny primitive (rather than inlining `bg-muted animate-pulse`
// everywhere) so the pulse timing/easing only needs tuning in one place.
export default function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`bg-muted animate-pulse rounded-md ${className}`} />;
}
