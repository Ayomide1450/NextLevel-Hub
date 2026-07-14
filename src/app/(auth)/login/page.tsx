"use client";
import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, getSession } from "next-auth/react";
import AuthShell from "@/components/layout/AuthShell";

function errorMessage(code: string | undefined): string {
  if (code === "EMAIL_NOT_VERIFIED") return "Please verify your email before logging in.";
  if (code === "OAuthAccountNotLinked")
    return "That email is already registered with a password. Log in with your password instead.";
  if (code === "NEW_DEVICE_CODE_SENT") return "We sent a verification code to your email — enter it below.";
  if (code === "INVALID_DEVICE_CODE") return "That code is wrong or has expired. Check your email for the latest one.";
  if (code) return "Incorrect email or password.";
  return "";
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/app/dashboard";
  const urlError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [error, setError] = useState(errorMessage(urlError ?? undefined));
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  // Strip ?error= from the URL right after reading it. Otherwise a dev-mode
  // Fast Refresh reload, a browser back/forward, or any other remount of this
  // page re-reads the SAME stale error from a previous unrelated attempt (e.g.
  // a failed Google sign-in) and shows it again during a later, unrelated
  // credentials attempt — even one that's actually still in progress.
  useEffect(() => {
    if (urlError) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("error");
      router.replace(`/login${params.toString() ? `?${params.toString()}` : ""}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResendSent(false);
    setLoading(true);

    const result = await signIn("credentials", { email, password, code: awaitingCode ? code : undefined, redirect: false });

    setLoading(false);
    if (result?.error) {
      setError(errorMessage(result.error));
      if (result.error === "NEW_DEVICE_CODE_SENT") setAwaitingCode(true);
      return;
    }

    // Recruiters land in their own dashboard by default — but respect an
    // explicit callbackUrl (e.g. middleware bounced them here from a
    // specific protected page they were actually trying to reach).
    if (!searchParams.get("callbackUrl")) {
      const session = await getSession();
      const role = (session?.user as { role?: string } | undefined)?.role;
      if (role === "RECRUITER") {
        router.push("/recruiter/dashboard");
        return;
      }
    }

    router.push(callbackUrl);
  }

  async function handleResend() {
    setResending(true);
    try {
      await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setResendSent(true);
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthShell title={awaitingCode ? "Confirm it's you" : "Welcome back"} subtitle={awaitingCode ? `Enter the code we sent to ${email}.` : "Log in to pick up where you left off."}>
      {!awaitingCode && (
        <>
          <div className="flex gap-3 mb-5">
            <button
              type="button"
              onClick={() => signIn("google", { callbackUrl })}
              className="flex-1 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink"
            >
              Google
            </button>
            <button
              type="button"
              onClick={() => signIn("linkedin", { callbackUrl })}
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
        </>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">
            {error}
            {error.includes("verify your email") && (
              <div className="mt-1.5">
                <button type="button" onClick={handleResend} disabled={resending} className="underline font-semibold">
                  {resending ? "Sending..." : resendSent ? "Sent — check your inbox" : "Resend verification email"}
                </button>
              </div>
            )}
          </div>
        )}

        {awaitingCode ? (
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Verification code</label>
            <input
              type="text"
              inputMode="numeric"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="6-digit code"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm tracking-widest"
            />
          </div>
        ) : (
          <>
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
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-ink/70">Password</label>
                <Link href="/forgot-password" className="text-xs text-teal font-semibold">Forgot?</Link>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
              />
            </div>
          </>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-60"
        >
          {loading ? "Checking..." : awaitingCode ? "Confirm and log in" : "Log in"}
        </button>
        {awaitingCode && (
          <button type="button" onClick={() => setAwaitingCode(false)} className="w-full text-xs text-ink/50 font-semibold">
            ← Use a different account
          </button>
        )}
      </form>
      {!awaitingCode && (
        <p className="text-xs text-ink/50 mt-5">
          New here? <Link href="/signup" className="text-ink font-semibold">Create an account</Link>
        </p>
      )}
    </AuthShell>
  );
}

// useSearchParams() (used inside LoginForm, for callbackUrl/error) requires a
// Suspense boundary during static generation — Next.js can't know the URL's
// query string at build time, so it needs an explicit fallback to render
// while that resolves client-side. Without this, `next build` fails outright
// (it doesn't just warn) on any route using useSearchParams.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
