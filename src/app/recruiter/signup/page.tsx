"use client";
import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import AuthShell from "@/components/layout/AuthShell";
import EmailField from "@/components/ui/EmailField";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";
import TurnstileWidget from "@/components/ui/TurnstileWidget";
import { isPasswordStrongEnough } from "@/lib/password-strength";
import { safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";

function RecruiterSignupForm() {
  const searchParams = useSearchParams();
  const inviteCallbackUrl = safeTeamInviteCallbackUrl(searchParams.get("callbackUrl"));
  const invitedEmail = searchParams.get("email") ?? "";
  const [form, setForm] = useState({ name: "", company: "", email: invitedEmail, password: "", confirmPassword: "" });
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!isPasswordStrongEnough(form.password)) {
      setError("Password must meet all the requirements shown below.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          company: form.company,
          email: form.email,
          password: form.password,
          role: "RECRUITER",
          turnstileToken,
          callbackUrl: inviteCallbackUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        setLoading(false);
        return;
      }
      setSentTo(form.email);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (sentTo) {
    const loginParams = new URLSearchParams({ email: sentTo });
    if (inviteCallbackUrl) loginParams.set("callbackUrl", inviteCallbackUrl);
    const loginHref = `/login?${loginParams.toString()}`;
    return (
      <AuthShell title="Check your email" subtitle={`We sent a verification link to ${sentTo}.`}>
        <p className="text-sm text-ink/65 mb-5">
          {inviteCallbackUrl
            ? "Verify your email, then log in — we'll bring you straight back to the team invitation."
            : "Verify your email, then log in at the regular login page — your recruiter dashboard will be there waiting."}
        </p>
        <Link href={loginHref} className="text-ink font-semibold text-sm">← Back to log in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Recruiter account" subtitle="Post roles to candidates who've already been AI-matched and reviewed.">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div role="alert" aria-live="polite" className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">{error}</div>
        )}
        <input
          aria-label="Your name"
          placeholder="Your name"
          required
          autoComplete="name"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
        <input
          aria-label="Company name"
          placeholder="Company name"
          required
          autoComplete="organization"
          value={form.company}
          onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
        <EmailField id="recruiter-email" name="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="Work email" />
        <PasswordInput
          id="recruiter-password"
          aria-label="Password (8+ characters)"
          placeholder="Password (8+ characters)"
          required
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
        />
        <PasswordStrengthChecklist password={form.password} />
        <PasswordInput
          id="recruiter-confirm-password"
          aria-label="Confirm password"
          placeholder="Confirm password"
          required
          autoComplete="new-password"
          value={form.confirmPassword}
          onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))}
        />
        <TurnstileWidget onVerify={setTurnstileToken} />
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-60"
        >
          {loading ? "Creating account..." : "Create recruiter account"}
        </button>
      </form>
      <p className="text-xs text-ink/50 mt-5">
        Looking for opportunities instead? <Link href="/signup" className="text-ink font-semibold">Sign up as a candidate</Link>
      </p>
    </AuthShell>
  );
}

export default function RecruiterSignupPage() {
  return (
    <Suspense fallback={null}>
      <RecruiterSignupForm />
    </Suspense>
  );
}
