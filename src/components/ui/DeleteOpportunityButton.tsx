"use client";
import { useRouter } from "next/navigation";

export default function DeleteOpportunityButton({ id }: { id: string }) {
  const router = useRouter();

  async function handleRequestDeletion() {
    if (!confirm("Request deletion of this opportunity? A Manager and Master Admin will need to approve it before it's actually removed.")) return;
    await fetch(`/api/opportunities/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <button onClick={handleRequestDeletion} className="text-coral font-semibold text-xs">
      Request deletion
    </button>
  );
}
