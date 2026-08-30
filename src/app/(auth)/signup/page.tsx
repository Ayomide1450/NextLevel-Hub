"use client";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { signIn } from "next-auth/react";
import AuthShell from "@/components/layout/AuthShell";
import EmailField from "@/components/ui/EmailField";
import PasswordInput from "@/components/ui/PasswordInput";
import PasswordStrengthChecklist from "@/components/ui/PasswordStrengthChecklist";
import TurnstileWidget from "@/components/ui/TurnstileWidget";
import CodeInput from "@/components/ui/CodeInput";
import { GoogleIcon, LinkedInIcon } from "@/components/ui/OAuthIcons";
import { isPasswordStrongEnough } from "@/lib/password-strength";
import { COUNTRIES } from "@/lib/options";
import { Check, Loader2, GraduationCap, Laptop, Building2, Briefcase, Landmark, Award, BookOpen } from "lucide-react";

const CATEGORY_OPTIONS = [
  { value: "SCHOLARSHIP", label: "Scholarships", icon: GraduationCap },
  { value: "REMOTE_JOB", label: "Remote Jobs", icon: Laptop },
  { value: "JOB", label: "Jobs (On-site/Hybrid)", icon: Building2 },
  { value: "INTERNSHIP", label: "Internships", icon: Briefcase },
  { value: "GRANT", label: "Grants", icon: Landmark },
  { value: "FELLOWSHIP", label: "Fellowships", icon: Award },
  { value: "FREE_TRAINING", label: "Free Training", icon: BookOpen },
];

const TOTAL_STEPS = 4;

function SignupForm() {
  const searchParams = useSearchParams();
  const noAccount = searchParams.get("noAccount") === "1";
  const [step, setStep] = useState(1);
  const [categories, setCategories] = useState<string[]>([]);
  const [country, setCountry] = useState("");
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [loadingCount, setLoadingCount] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  const [verifyingCode, setVerifyingCode] = useState(false);

  function toggleCategory(value: string) {
    setCategories((prev) => (prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value]));
  }

  // Fetch a REAL, live count the moment the teaser step is reached — not a
  // decorative number. If the query fails for any reason, fail open with a
  // generic-but-still-true message rather than blocking the flow.
  useEffect(() => {
    if (step !== 3) return;
    setLoadingCount(true);
    const params = new URLSearchParams();
    if (categories.length > 0) params.set("categories", categories.join(","));
    if (country) params.set("country", country);
    fetch(`/api/opportunities/count?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => setMatchCount(typeof data.count === "number" ? data.count : null))
      .catch(() => setMatchCount(null))
      .finally(() => setLoadingCount(false));
  }, [step, categories, country]);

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
        body: JSON.stringify({ name, email, password, turnstileToken, country, careerInterests: categories }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        setLoading(false);
        return;
      }
      setSentTo(email);
    } catch {
      setError("Network error. Please try again.");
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

  // overrideCode lets CodeInput's onComplete pass the just-typed digits
  // straight through instead of reading them back off state, which wouldn't
  // have committed yet in the same tick as setCodeInput.
  async function handleVerifyCode(overrideCode?: string) {
    setVerifyingCode(true);
    setCodeError("");
    try {
      const res = await fetch("/api/auth/verify-email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: sentTo, code: overrideCode ?? codeInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCodeError(data.error || "Something went wrong.");
        return;
      }
      window.location.href = "/login?verified=1";
    } catch {
      setCodeError("Network error. Please try again.");
    } finally {
      setVerifyingCode(false);
    }
  }

  if (sentTo) {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a verification link to ${sentTo}.`}>
        <div className="w-12 h-12 rounded-full bg-teal/10 flex items-center justify-center mb-5 fade-scale-in-anim">
          <Check size={22} className="text-teal" />
        </div>
        <p className="text-sm text-ink/65 mb-5">
          Click the link in that email to activate your account, then log in. Don&apos;t see it? Check your spam or junk folder.
        </p>

        <div className="bg-muted rounded-xl p-4 mb-5">
          <p className="text-xs font-semibold text-ink/70 mb-2">Or type the 6-digit code from that same email:</p>
          {codeError && <p className="text-xs text-coral mb-2">{codeError}</p>}
          <div className="flex gap-2">
            <CodeInput
              value={codeInput}
              onChange={setCodeInput}
              onComplete={(digits) => handleVerifyCode(digits)}
              placeholder="123456"
              className="flex-1 border-[1.5px] border-line-2 rounded-lg px-3 py-2 text-sm text-center tracking-[0.3em]"
            />
            <button
              onClick={() => handleVerifyCode()}
              disabled={codeInput.length !== 6 || verifyingCode}
              className="bg-ink text-white text-xs font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
            >
              {verifyingCode ? "..." : "Verify"}
            </button>
          </div>
        </div>

        <button onClick={handleResend} disabled={resending} className="text-sm font-semibold text-teal disabled:opacity-60">
          {resending ? "Sending..." : "Didn't get it? Resend the link"}
        </button>
        <p className="text-xs text-ink/50 mt-5">
          <Link href="/login" className="text-ink font-semibold">← Back to log in</Link>
        </p>
      </AuthShell>
    );
  }

  const stepTitles = [
    "What are you looking for?",
    "Where are you based?",
    "Good news",
    "Create your account",
  ];
  const stepSubtitles = [
    "Pick as many as apply — this shapes what we show you first.",
    "So we can prioritize opportunities open to you, and remote roles everywhere.",
    "",
    "Save your matches and get notified before deadlines.",
  ];

  return (
    <AuthShell title={stepTitles[step - 1]} subtitle={stepSubtitles[step - 1]}>
      {/* Progress indicator */}
      <div className="flex gap-1.5 mb-7" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={TOTAL_STEPS}>
        {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
          <div key={i} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i < step ? "bg-gold" : "bg-line"}`} />
        ))}
      </div>

      <div key={step} className="fade-slide-in-anim">
        {error && (
          <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mb-3.5" role="alert" aria-live="polite">
            {error}
          </div>
        )}

        {step === 1 && (
          <>
            {noAccount && (
              <div className="bg-gold/10 border border-gold/30 text-ink text-[13px] rounded-lg px-3.5 py-2.5 mb-5">
                We couldn&apos;t find an account with that Google/LinkedIn email. Create one below — it only takes a minute.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-6">
              {CATEGORY_OPTIONS.map((opt) => {
                const active = categories.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleCategory(opt.value)}
                    aria-pressed={active}
                    className={`flex items-center gap-2.5 px-4 py-3.5 rounded-xl border-[1.5px] text-left text-sm font-medium transition-all duration-200 ${
                      active ? "border-gold bg-gold/10 text-ink" : "border-line-2 text-ink/70 hover:border-ink/30"
                    }`}
                  >
                    <opt.icon size={17} className={active ? "text-gold-deep" : "text-ink/40"} />
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={categories.length === 0}
              onClick={() => setStep(2)}
              className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-40 transition-all duration-300 hover:enabled:-translate-y-0.5"
            >
              Continue
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <label htmlFor="signup-country" className="sr-only">Country</label>
            <select
              id="signup-country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white mb-6"
            >
              <option value="">Select your country</option>
              {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setStep(1)} className="px-5 py-3 rounded-xl border-[1.5px] border-line-2 text-ink/65 text-sm font-semibold">
                Back
              </button>
              <button
                type="button"
                disabled={!country}
                onClick={() => setStep(3)}
                className="flex-1 bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-40 transition-all duration-300 hover:enabled:-translate-y-0.5"
              >
                Continue
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="bg-muted rounded-2xl p-6 mb-6 text-center">
              {loadingCount ? (
                <Loader2 size={28} className="animate-spin text-gold mx-auto" />
              ) : matchCount === null ? (
                // The count fetch failed (network hiccup, API down) — say so
                // honestly instead of falling back to a fabricated number
                // that has no relationship to real data.
                <p className="text-ink/65 text-sm">Couldn&apos;t load a live count right now — you&apos;ll still see real matches after signup.</p>
              ) : (
                <>
                  <div className="font-display text-[40px] font-semibold text-ink">{matchCount}</div>
                  <p className="text-ink/65 text-sm mt-1">
                    {matchCount === 1 ? "opportunity" : "opportunities"} matching what you picked{country ? ` in ${country}` : ""}
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl transition-all duration-300 hover:-translate-y-0.5"
            >
              Save these matches — create account
            </button>
            <button type="button" onClick={() => setStep(2)} className="w-full text-center text-xs text-ink/50 font-semibold mt-3">
              ← Back
            </button>
          </>
        )}

        {step === 4 && (
          <>
            <div className="flex gap-3 mb-5">
              <button
                type="button"
                onClick={() => signIn("google", { callbackUrl: "/app/onboarding" })}
                className="flex-1 flex items-center justify-center gap-2 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink hover:bg-ink/[0.03] transition-colors"
              >
                <GoogleIcon />
                Google
              </button>
              <button
                type="button"
                onClick={() => signIn("linkedin", { callbackUrl: "/app/onboarding" })}
                className="flex-1 flex items-center justify-center gap-2 border-[1.5px] border-line-2 rounded-xl py-2.5 text-sm font-semibold text-ink hover:bg-ink/[0.03] transition-colors"
              >
                <LinkedInIcon />
                LinkedIn
              </button>
            </div>
            <div className="flex items-center gap-3 mb-5">
              <div className="flex-1 h-px bg-line" />
              <span className="font-mono text-xs text-ink/40">OR</span>
              <div className="flex-1 h-px bg-line" />
            </div>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="signup-name" className="text-xs font-semibold text-ink/70 mb-1.5 block">Full name</label>
              <input
                id="signup-name"
                name="name"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="signup-email" className="text-xs font-semibold text-ink/70 mb-1.5 block">Email</label>
              <EmailField id="signup-email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label htmlFor="signup-password" className="text-xs font-semibold text-ink/70 mb-1.5 block">Password</label>
              <PasswordInput
                id="signup-password"
                name="password"
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="8+ characters"
              />
              <PasswordStrengthChecklist password={password} />
            </div>
            <div>
              <label htmlFor="signup-confirm-password" className="text-xs font-semibold text-ink/70 mb-1.5 block">Confirm password</label>
              <PasswordInput
                id="signup-confirm-password"
                name="confirmPassword"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <TurnstileWidget onVerify={setTurnstileToken} />
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-70 transition-all duration-300 hover:enabled:-translate-y-0.5 hover:enabled:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)]"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              {loading ? "Creating account..." : "Create account"}
            </button>
            <button type="button" onClick={() => setStep(3)} className="w-full text-center text-xs text-ink/50 font-semibold">
              ← Back
            </button>
          </form>
          </>
        )}
      </div>

      {step === 1 && (
        <p className="text-xs text-ink/50 mt-5">
          Already have an account? <Link href="/login" className="text-ink font-semibold">Log in</Link>
        </p>
      )}
    </AuthShell>
  );
}

// useSearchParams() (used above, for the noAccount hint) requires a Suspense
// boundary during static generation — see the login page fix earlier for
// the same reasoning: without this, `next build` fails outright.
export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}
