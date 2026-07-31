"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function UserSecurityActions({
  id,
  suspended,
  lockedUntil,
  forcePasswordReset,
}: {
  id: string;
  suspended: boolean;
  lockedUntil: string | null;
  forcePasswordReset: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const isLocked = lockedUntil && new Date(lockedUntil) > new Date();

  async function act(action: string, confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setLoading(true);
    const res = await fetch(`/api/admin/users/${id}/security`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "That action failed.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {suspended ? (
        <button onClick={() => act("unsuspend")} disabled={loading} className="text-teal text-xs font-semibold">Unsuspend</button>
      ) : (
        <button onClick={() => act("suspend", "Suspend this account? They won't be able to log in.")} disabled={loading} className="text-coral text-xs font-semibold">Suspend</button>
      )}
      {isLocked && (
        <button onClick={() => act("unlock")} disabled={loading} className="text-teal text-xs font-semibold">Unlock</button>
      )}
      {!forcePasswordReset && (
        <button onClick={() => act("force-reset")} disabled={loading} className="text-ink/65 text-xs font-semibold">Force reset</button>
      )}
      <button onClick={() => act("logout-everywhere", "Log this user out of all their active sessions?")} disabled={loading} className="text-ink/65 text-xs font-semibold">
        Log out everywhere
      </button>
    </div>
  );
}
