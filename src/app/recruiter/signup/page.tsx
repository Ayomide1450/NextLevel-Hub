"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/layout/AuthShell";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";
import TurnstileWidget from "@/components/ui/TurnstileWidget";
import { isPasswordStrongEnough } from "@/lib/password-strength";

export default function RecruiterSignupPage() {
  const [form, setForm] = useState({ name: "", company: "", email: "", password: "", confirmPassword: "" });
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
          name: `${form.name} (${form.company})`,
          email: form.email,
          password: form.password,
          role: "RECRUITER",
          turnstileToken,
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
    return (
      <AuthShell title="Check your email" subtitle={`We sent a verification link to ${sentTo}.`}>
        <p className="text-sm text-ink/60 mb-5">
          Verify your email, then log in at the regular login page — your recruiter dashboard will be there waiting.
        </p>
        <Link href="/login" className="text-ink font-semibold text-sm">← Back to log in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Recruiter account" subtitle="Post roles to candidates who've already been AI-matched and reviewed.">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">{error}</div>
        )}
        <input
          placeholder="Your name"
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
        <input
          placeholder="Company name"
          required
          value={form.company}
          onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
        <input
          type="email"
          placeholder="Work email"
          required
          value={form.email}
          onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
        <PasswordInput
          placeholder="Password (8+ characters)"
          required
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
        />
        <PasswordStrengthChecklist password={form.password} />
        <PasswordInput
          placeholder="Confirm password"
          required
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
