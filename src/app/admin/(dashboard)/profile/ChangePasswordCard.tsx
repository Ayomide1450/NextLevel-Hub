"use client";
import { useState } from "react";
import { KeyRound, Check } from "lucide-react";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";

// Self-service password change for the logged-in admin — there was
// previously no way to do this short of a Master Admin editing passwordHash
// directly in Prisma Studio. See the API route's own comment for why current
// password verification is required.
export default function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess(false);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation don't match.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/profile/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't change your password — please try again.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change your password — please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mt-6">
      <h3 className="font-display text-lg font-semibold text-ink mb-1 flex items-center gap-2">
        <KeyRound size={18} className="text-ink/50" /> Change password
      </h3>
      <p className="text-sm text-ink/60 mb-4">Update the password you use to sign in to /admin/login.</p>
      <form onSubmit={handleSubmit} className="space-y-3 max-w-sm">
        <div>
          <label htmlFor="admin-current-password" className="text-xs font-semibold text-ink/70 mb-1.5 block">Current password</label>
          <PasswordInput
            id="admin-current-password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="admin-new-password" className="text-xs font-semibold text-ink/70 mb-1.5 block">New password</label>
          <PasswordInput
            id="admin-new-password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <PasswordStrengthChecklist password={newPassword} />
        </div>
        <div>
          <label htmlFor="admin-confirm-password" className="text-xs font-semibold text-ink/70 mb-1.5 block">Confirm new password</label>
          <PasswordInput
            id="admin-confirm-password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {success && (
          <p className="text-sm text-green-700 flex items-center gap-1.5">
            <Check size={16} /> Password updated.
          </p>
        )}
        <button
          type="submit"
          disabled={saving}
          className="bg-ink text-white font-semibold text-sm px-4 py-2.5 rounded-xl disabled:opacity-60"
        >
          {saving ? "Saving..." : "Update password"}
        </button>
      </form>
    </div>
  );
}
