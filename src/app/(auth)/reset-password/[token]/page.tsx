"use client";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import AuthShell from "@/components/layout/AuthShell";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";
import { isPasswordStrongEnough } from "@/lib/password-strength";

export default function ResetPasswordPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!isPasswordStrongEnough(password)) {
      setError("Password must meet all the requirements shown below.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: params.token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      setDone(true);
      setTimeout(() => router.push("/login"), 2000);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthShell title="Password updated" subtitle="Redirecting you to log in...">
        <Link href="/login" className="text-ink font-semibold text-sm">Go to log in now →</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Set a new password" subtitle="Choose something you haven't used before.">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">{error}</div>
        )}
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">New password</label>
          <PasswordInput
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8+ characters"
          />
          <PasswordStrengthChecklist password={password} />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Confirm new password</label>
          <PasswordInput
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your password"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-60"
        >
          {loading ? "Saving..." : "Set new password"}
        </button>
      </form>
    </AuthShell>
  );
}
