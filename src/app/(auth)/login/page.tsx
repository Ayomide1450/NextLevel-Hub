"use client";
import { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, getSession } from "next-auth/react";
import AuthShell from "@/components/layout/AuthShell";
import PasswordInput from "@/components/ui/PasswordInput";
import CodeInput from "@/components/ui/CodeInput";
import { GoogleIcon, LinkedInIcon } from "@/components/ui/OAuthIcons";
import { safeCallbackUrl, safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";

function reasonMessage(reason: string | undefined, retryAfterMs?: number): string {
  if (reason === "EMAIL_NOT_VERIFIED") return "Please verify your email before logging in.";
  if (reason === "NEW_DEVICE_CODE_SENT") return "We sent a verification code to your email — enter it below.";
  if (reason === "INVALID_DEVICE_CODE") return "That code is wrong or has expired. Check your email for the latest one.";
  if (reason === "TWO_FACTOR_REQUIRED") return "Enter the 6-digit code from your authenticator app.";
  if (reason === "INVALID_TWO_FACTOR_CODE") return "That code is wrong — check your authenticator app and try again.";
  if (reason === "WRONG_CREDENTIALS") return "Incorrect email or password.";
  if (reason === "ACCOUNT_SUSPENDED") return "This account has been suspended. Contact support if you think this is a mistake.";
  if (reason === "PASSWORD_RESET_REQUIRED") return "For security, you need to reset your password before logging in again.";
  if (reason === "ACCOUNT_LOCKED") {
    const minutes = retryAfterMs ? Math.ceil(retryAfterMs / 60000) : null;
    return `Too many failed attempts. Try again in ${minutes ?? "a few"} minute${minutes === 1 ? "" : "s"}, or reset your password.`;
  }
  if (reason === "RATE_LIMITED") return "Too many login attempts from this connection. Please wait a few minutes and try again.";
  if (reason === "IP_BANNED") {
    const minutes = retryAfterMs ? Math.ceil(retryAfterMs / 60000) : null;
    return `Too many failed attempts from this network. Try again in ${minutes ?? "about an hour"}${minutes ? ` minute${minutes === 1 ? "" : "s"}` : ""}.`;
  }
  return "Something went wrong. Please try again.";
}

function oauthErrorMessage(code: string | undefined): string {
  if (code === "OAuthAccountNotLinked")
    return "That email is already registered with a password. Log in with your password instead.";
  if (code) return "Something went wrong signing in. Please try again.";
  return "";
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(searchParams.get("callbackUrl"), "/app/dashboard");
  const emailParam = searchParams.get("email");
  const emailVerified = searchParams.get("verified") === "1";
  const urlError = searchParams.get("error");
  const inviteCallbackUrl = safeTeamInviteCallbackUrl(callbackUrl);
  const signupParams = new URLSearchParams();
  if (inviteCallbackUrl) signupParams.set("callbackUrl", inviteCallbackUrl);
  if (emailParam) signupParams.set("email", emailParam);
  const signupHref = inviteCallbackUrl
    ? `/recruiter/signup${signupParams.toString() ? `?${signupParams.toString()}` : ""}`
    : "/signup";

  const [email, setEmail] = useState(emailParam ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [awaitingTwoFactor, setAwaitingTwoFactor] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState(oauthErrorMessage(urlError ?? undefined));
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const submitRequestId = useRef(0);
  const [resending, setResending] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  // Pre-fill a remembered email on return visits — this only ever stores an
  // email address locally, never a password or session token, and never
  // changes how long a session lasts (that's controlled solely by
  // auth.config.ts's session settings).
  useEffect(() => {
    if (emailParam) return;
    const remembered = localStorage.getItem("nlh_remembered_email");
    if (remembered) {
      setEmail(remembered);
      setRememberMe(true);
    }
  }, [emailParam]);

  // Strip ?error= from the URL right after reading it — same reasoning as
  // before: a stale OAuth error shouldn't resurface on an unrelated later attempt.
  useEffect(() => {
    if (urlError) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("error");
      router.replace(`/login${params.toString() ? `?${params.toString()}` : ""}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // overrides lets CodeInput's onComplete pass the just-typed digits straight
  // through instead of reading them back off state — setCode/setTwoFactorCode
  // and this call both happen in the same tick, so state wouldn't have
  // committed yet if we relied on the closure instead.
  async function handleSubmit(e?: React.FormEvent, overrides?: { code?: string; twoFactorCode?: string }) {
    e?.preventDefault();
    // Guard against overlapping submissions — pressing Enter while a
    // previous request is still in flight (easy to do while re-typing a
    // code) could otherwise fire two requests at once; if their responses
    // arrive out of order, a stale result could override the real one.
    if (loading || redirecting) return;

    const effectiveCode = overrides?.code ?? code;
    const effectiveTwoFactorCode = overrides?.twoFactorCode ?? twoFactorCode;

    const requestId = ++submitRequestId.current;
    setError("");
    setResendSent(false);
    setLoading(true);

    try {
      // Step 1: check credentials + device trust via a plain API call we fully
      // control the response shape of — NextAuth's own signIn() with
      // redirect:false does NOT expose which specific reason a Credentials
      // login failed for (confirmed directly: it always returns the generic
      // "CredentialsSignin" string, never our custom codes). That's why this
      // extra step exists instead of reading the reason off signIn() itself.
      const precheckRes = await fetch("/api/auth/precheck-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          code: awaitingCode ? effectiveCode : undefined,
          twoFactorCode: awaitingTwoFactor ? effectiveTwoFactorCode : undefined,
        }),
      });
      // If a newer submission has started since this one began, this response
      // is stale — drop it entirely rather than let it clobber a more recent,
      // more accurate state.
      if (requestId !== submitRequestId.current) return;
      // precheckRes.json() throws on a non-JSON body (e.g. a 500 with an HTML
      // error page) — previously uncaught, which left the button stuck on
      // "loading" forever with no error shown, since nothing downstream of
      // the throw ever ran to reset it. The try/catch around this whole step
      // is what actually fixes that, not this .ok check on its own.
      if (!precheckRes.ok && precheckRes.status >= 500) {
        setLoading(false);
        setError("Something went wrong. Please try again.");
        return;
      }
      const precheck = await precheckRes.json();

      if (!precheck.ok) {
        setLoading(false);
        setError(reasonMessage(precheck.reason, precheck.retryAfterMs));
        setAwaitingCode(precheck.reason === "NEW_DEVICE_CODE_SENT" || precheck.reason === "INVALID_DEVICE_CODE");
        setAwaitingTwoFactor(precheck.reason === "TWO_FACTOR_REQUIRED" || precheck.reason === "INVALID_TWO_FACTOR_CODE");
        return;
      }

      // Step 2: credentials + device are already confirmed good — this call
      // will simply succeed (authorize() re-checks the same things and finds
      // them fine, since nothing changed in between). twoFactorCode must still
      // be passed here explicitly — unlike device-trust (which persists once
      // trusted in the DB), a 2FA code has to be re-validated on every single
      // signIn call, so omitting it here would fail even after a successful precheck.
      const result = await signIn("credentials", {
        email,
        password,
        twoFactorCode: awaitingTwoFactor ? effectiveTwoFactorCode : undefined,
        redirect: false,
      });

      if (result?.error) {
        // Shouldn't normally happen given the precheck just passed, but if it
        // ever does, don't leave the user stuck on a silent failure.
        setLoading(false);
        setError("Something went wrong. Please try again.");
        return;
      }

      // Deliberately do NOT setLoading(false) here — the button stays disabled
      // ("Redirecting...") until the page actually navigates away. Re-enabling
      // it on success (the previous behavior) created a brief window where a
      // successful login's button looked clickable again, and someone unsure
      // whether it "worked" could click it a second time.
      if (rememberMe) {
        localStorage.setItem("nlh_remembered_email", email);
      } else {
        localStorage.removeItem("nlh_remembered_email");
      }

      setRedirecting(true);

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
    } catch {
      if (requestId !== submitRequestId.current) return;
      setLoading(false);
      setError("Something went wrong. Please check your connection and try again.");
    }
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
    <AuthShell
      title={awaitingTwoFactor ? "Two-factor authentication" : awaitingCode ? "Confirm it's you" : "Welcome back"}
      subtitle={awaitingTwoFactor ? "Enter the code from your authenticator app." : awaitingCode ? `Enter the code we sent to ${email}.` : "Log in to pick up where you left off."}
    >
      {!awaitingCode && !awaitingTwoFactor && (
        <>
          <div className="flex gap-3 mb-5">
            <button
              type="button"
              onClick={() => signIn("google-login", { callbackUrl })}
              className="flex-1 flex items-center justify-center gap-2 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink hover:bg-ink/[0.03] transition-colors"
            >
              <GoogleIcon />
              Google
            </button>
            <button
              type="button"
              onClick={() => signIn("linkedin-login", { callbackUrl })}
              className="flex-1 flex items-center justify-center gap-2 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink hover:bg-ink/[0.03] transition-colors"
            >
              <LinkedInIcon />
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
          <div role="alert" aria-live="polite" className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">
            {error}
            {error.includes("verify your email") && (
              <div className="mt-1.5">
                <button type="button" onClick={handleResend} disabled={resending} className="underline font-semibold">
                  {resending ? "Sending..." : resendSent ? "Sent — check your inbox (and spam folder)" : "Resend verification email"}
                </button>
              </div>
            )}
            {error.includes("reset your password before logging in") && (
              <div className="mt-1.5">
                <Link href="/forgot-password" className="underline font-semibold">Reset your password</Link>
              </div>
            )}
          </div>
        )}

        {emailVerified && (
          <div className="bg-teal/10 border border-teal/30 text-teal text-[13px] rounded-lg px-3.5 py-2.5">
            Email verified — log in to continue.
          </div>
        )}
        {awaitingTwoFactor ? (
          <div>
            <label htmlFor="login-2fa-code" className="text-xs font-semibold text-ink/70 mb-1.5 block">Authenticator app code</label>
            <CodeInput
              id="login-2fa-code"
              name="twoFactorCode"
              required
              autoFocus
              value={twoFactorCode}
              onChange={setTwoFactorCode}
              onComplete={(digits) => handleSubmit(undefined, { twoFactorCode: digits })}
            />
          </div>
        ) : awaitingCode ? (
          <div>
            <label htmlFor="login-code" className="text-xs font-semibold text-ink/70 mb-1.5 block">Verification code</label>
            <CodeInput
              id="login-code"
              name="code"
              required
              autoFocus
              value={code}
              onChange={setCode}
              onComplete={(digits) => handleSubmit(undefined, { code: digits })}
            />
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="login-email" className="text-xs font-semibold text-ink/70 mb-1.5 block">Email</label>
              <input
                id="login-email"
                name="email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@email.com"
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label htmlFor="login-password" className="text-xs font-semibold text-ink/70">Password</label>
                <Link href="/forgot-password" className="text-xs text-teal font-semibold">Forgot?</Link>
              </div>
              <PasswordInput
                id="login-password"
                name="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink/65 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-line-2"
              />
              Remember my email on this device
            </label>
          </>
        )}

        <button
          type="submit"
          disabled={loading || redirecting}
          className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-70 transition-all duration-300 hover:enabled:-translate-y-0.5 hover:enabled:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)]"
        >
          {(loading || redirecting) && <Loader2 size={16} className="animate-spin" />}
          {redirecting ? "Redirecting..." : loading ? "Checking..." : awaitingCode ? "Confirm and log in" : "Log in"}
        </button>
        {(awaitingCode || awaitingTwoFactor) && (
          <button
            type="button"
            onClick={() => { setAwaitingCode(false); setAwaitingTwoFactor(false); }}
            className="w-full text-xs text-ink/50 font-semibold"
          >
            ← Use a different account
          </button>
        )}
      </form>
      {!awaitingCode && !awaitingTwoFactor && (
        <p className="text-xs text-ink/50 mt-5">
          New here? <Link href={signupHref} className="text-ink font-semibold">Create an account</Link>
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
