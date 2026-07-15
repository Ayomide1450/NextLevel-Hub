"use client";
import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import AuthShell from "@/components/layout/AuthShell";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";
import TurnstileWidget from "@/components/ui/TurnstileWidget";
import { isPasswordStrongEnough } from "@/lib/password-strength";

export default function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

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
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, turnstileToken }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        setLoading(false);
        return;
      }

      // Don't sign in yet — the account needs email verification first.
      setSentTo(email);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setResending(true);
    try {
      await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: sentTo }),
      });
    } finally {
      setResending(false);
    }
  }

  if (sentTo) {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a verification link to ${sentTo}.`}>
        <p className="text-sm text-ink/60 mb-5">
          Click the link in that email to activate your account, then log in.
        </p>
        <button
          onClick={handleResend}
          disabled={resending}
          className="text-sm font-semibold text-teal disabled:opacity-60"
        >
          {resending ? "Sending..." : "Didn't get it? Resend the link"}
        </button>
        <p className="text-xs text-ink/50 mt-5">
          <Link href="/login" className="text-ink font-semibold">← Back to log in</Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create your account" subtitle="Start discovering opportunities matched to you — free.">
      <div className="flex gap-3 mb-5">
        <button
          type="button"
          onClick={() => signIn("google", { callbackUrl: "/app/onboarding" })}
          className="flex-1 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink"
        >
          Google
        </button>
        <button
          type="button"
          onClick={() => signIn("linkedin", { callbackUrl: "/app/onboarding" })}
          className="flex-1 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink"
        >
          LinkedIn
        </button>
      </div>
      <div className="flex items-center gap-3 my-5">
        <div className="flex-1 h-px bg-line" />
        <span className="font-mono text-xs text-ink/40">OR</span>
        <div className="flex-1 h-px bg-line" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">
            {error}
            {error.toLowerCase().includes("already exists") && (
              <>
                {" "}
                <Link href="/login" className="underline font-semibold">Log in</Link>
              </>
            )}
          </div>
        )}
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Full name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Amaka Obi"
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Password</label>
          <PasswordInput
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8+ characters"
          />
          <PasswordStrengthChecklist password={password} />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Confirm password</label>
          <PasswordInput
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your password"
          />
        </div>
        <TurnstileWidget onVerify={setTurnstileToken} />
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-60"
        >
          {loading ? "Creating account..." : "Create account"}
        </button>
      </form>
      <p className="text-xs text-ink/50 mt-5">
        Already have an account? <Link href="/login" className="text-ink font-semibold">Log in</Link>
      </p>
    </AuthShell>
  );
}
