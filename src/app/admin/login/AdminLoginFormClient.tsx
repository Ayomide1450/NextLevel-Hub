"use client";
import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, getSession, signOut } from "next-auth/react";
import { ShieldCheck } from "lucide-react";
import PasswordInput from "@/components/ui/PasswordInput";
import CodeInput from "@/components/ui/CodeInput";
import { safeCallbackUrl } from "@/lib/safe-callback-url";

function AdminLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "/admin");
  // Forwarded through to authorize() (src/auth.ts) so a successful login
  // can consume the invite and trust this device — see this page's
  // page.tsx for the gate that required one (or an already-trusted device)
  // just to reach this form at all. Absent entirely for an already-trusted
  // device's normal return visit, which never needed an invite param.
  const inviteToken = searchParams.get("invite") ?? undefined;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function logAttempt(outcome: string) {
    fetch("/api/admin/log-attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, outcome }),
    }).catch(() => {}); // best-effort — never block login on this
  }

  // overrideCode lets CodeInput's onComplete pass the just-typed digits
  // straight through instead of reading them back off state — setCode and
  // this call both happen in the same tick, so state wouldn't have
  // committed yet if we relied on the closure instead.
  async function handleSubmit(e?: React.FormEvent, overrideCode?: string) {
    e?.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);

    const effectiveCode = overrideCode ?? code;

    try {
      // Precheck first — same reasoning as the regular login page: NextAuth's
      // signIn() only ever returns a generic error, never a specific reason,
      // so this is what actually lets us show "enter your 2FA code" instead
      // of a wrong-password-shaped message.
      const precheckRes = await fetch("/api/admin/precheck-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, code: awaitingCode ? effectiveCode : undefined, inviteToken }),
      });
      const precheck = await precheckRes.json();

      if (!precheck.ok) {
        if (precheck.reason === "TWO_FACTOR_REQUIRED") {
          setAwaitingCode(true);
          setLoading(false);
          return;
        }
        if (precheck.reason === "INVALID_TWO_FACTOR_CODE") {
          setError("That code doesn't match — check your authenticator app.");
          setLoading(false);
          return;
        }
        if (precheck.reason === "RATE_LIMITED") {
          setError("Too many attempts — please wait a few minutes.");
          setLoading(false);
          return;
        }
        if (precheck.reason === "IP_BANNED") {
          const minutes = precheck.retryAfterMs ? Math.ceil(precheck.retryAfterMs / 60000) : null;
          setError(`Too many failed attempts from this network. Try again in ${minutes ?? "about an hour"}${minutes ? ` minute${minutes === 1 ? "" : "s"}` : ""}.`);
          setLoading(false);
          return;
        }
        if (precheck.reason === "ACCOUNT_LOCKED") {
          // AccountLocked now covers two distinct causes (repeated wrong
          // passwords, or repeated wrong 2FA codes) that share one exception
          // type — kept generic here rather than guessing which one applies.
          const minutes = precheck.retryAfterMs ? Math.ceil(precheck.retryAfterMs / 60000) : null;
          setError(`Too many failed attempts. Try again in ${minutes ?? "a few"} minute${minutes === 1 ? "" : "s"}.`);
          setLoading(false);
          return;
        }
        if (precheck.reason === "ACCOUNT_SUSPENDED") {
          setError("This admin account has been suspended.");
          setLoading(false);
          return;
        }
        if (precheck.reason === "DEVICE_NOT_AUTHORIZED") {
          setError("This device isn't recognized. Ask another admin for a fresh invite link, or generate one yourself from a device you're already signed in on.");
          setLoading(false);
          return;
        }
        logAttempt("WRONG_CREDENTIALS");
        setError("Incorrect email or password.");
        setLoading(false);
        return;
      }

      const result = await signIn("admin-credentials", { email, password, code: awaitingCode ? effectiveCode : undefined, inviteToken, redirect: false });

      if (result?.error) {
        logAttempt("WRONG_CREDENTIALS");
        setError("Incorrect email or password.");
        setLoading(false);
        return;
      }

      // Confirm the resulting session really is an admin session before proceeding —
      // belt-and-suspenders alongside the provider-level check.
      const session = await getSession();
      if ((session?.user as { accountType?: string } | undefined)?.accountType !== "admin") {
        logAttempt("NOT_ADMIN");
        setError("This isn't a recognized admin account.");
        await signOut({ redirect: false });
        setLoading(false);
        return;
      }

      logAttempt("SUCCESS");
      router.push(callbackUrl);
    } catch (err) {
      // Without this, a dropped connection at any point above (precheck
      // fetch, signIn, getSession) threw past every setLoading(false) call
      // and left the button permanently stuck on "Signing in..." until a
      // manual reload — the same class of bug already fixed on the voice
      // interview panel.
      setError(err instanceof TypeError ? "Your connection dropped before this could finish — check your signal and try again." : "Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8">
          <div className="w-12 h-12 rounded-xl bg-gold flex items-center justify-center mb-4">
            <ShieldCheck size={24} className="text-ink" />
          </div>
          <h1 className="font-display text-xl font-semibold text-white">NextLevel Hub</h1>
          <p className="text-white/50 text-sm mt-1">Admin sign-in</p>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div role="alert" aria-live="polite" className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">
                {error}
              </div>
            )}
            {!awaitingCode ? (
              <>
                <div>
                  <label htmlFor="admin-login-email" className="text-xs font-semibold text-white/60 mb-1.5 block">Email</label>
                  <input
                    id="admin-login-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@nextlevelhub.com"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label htmlFor="admin-login-password" className="text-xs font-semibold text-white/60 mb-1.5 block">Password</label>
                  <PasswordInput
                    id="admin-login-password"
                    dark
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="admin-login-code" className="text-xs font-semibold text-white/60 mb-1.5 block">6-digit code from your authenticator app</label>
                <CodeInput
                  id="admin-login-code"
                  dark
                  autoFocus
                  value={code}
                  onChange={setCode}
                  onComplete={(digits) => handleSubmit(undefined, digits)}
                  placeholder="123456"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-60"
            >
              {loading ? "Signing in..." : awaitingCode ? "Verify code" : "Sign in"}
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-white/30 mt-6">
          This is a restricted area. Access attempts are logged.
        </p>
      </div>
    </div>
  );
}

// Same requirement as the regular login page — useSearchParams (for
// callbackUrl/invite) needs a Suspense boundary or `next build` fails outright.
export default function AdminLoginFormClient() {
  return (
    <Suspense fallback={null}>
      <AdminLoginForm />
    </Suspense>
  );
}
