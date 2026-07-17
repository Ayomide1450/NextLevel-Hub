"use client";
import { useState } from "react";
import { signOut } from "next-auth/react";

export default function RecruiterSettingsPage() {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    await fetch("/api/account", { method: "DELETE" });
    await signOut({ callbackUrl: "/" });
  }

  return (
    <div className="max-w-lg">
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Settings</h2>
      <div className="bg-white border border-coral/30 rounded-2xl p-6">
        <h3 className="text-base font-semibold text-coral mb-2">Danger zone</h3>
        <p className="text-sm text-ink/50 mb-3">
          Deleting your recruiter account is permanent — your listings, applicant records, and account are all removed.
        </p>
        {!confirming ? (
          <button onClick={() => setConfirming(true)} className="text-coral text-sm font-semibold">
            Delete my account
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button onClick={handleDelete} disabled={deleting} className="bg-coral text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60">
              {deleting ? "Deleting..." : "Yes, permanently delete"}
            </button>
            <button onClick={() => setConfirming(false)} className="text-sm text-ink/50 font-semibold">
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
