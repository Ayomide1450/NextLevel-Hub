"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AlertCircle, Clock, FileText, Loader2, ShieldAlert } from "lucide-react";

// Self-registration for a candidate who found this assessment through a job
// post rather than an invitation email.
//
// The form asks for a name and the email they applied with, and nothing
// else. Every extra field here is a field a real candidate abandons the form
// over, and none of the obvious additions (phone, LinkedIn, CV) is needed to
// sit a test — the company already has whatever they applied with.
//
// It is explicit, on the page, that this registration is self-reported. The
// recruiter sees the same fact on their side, so the one thing that must not
// happen — a self-asserted identity reading as a verified one — can't.

type LinkInfo = {
  companyName: string;
  roleTitle: string;
  title: string;
  instructions: string;
  roleFamilyLabel: string;
  competencies: string[];
  durationSeconds: number;
  questionCount: number;
  open: boolean;
  closedMessage: string | null;
};

export default function PublicAssessmentApply({ token }: { token: string }) {
  const router = useRouter();

  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/assessments/public/${token}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(data?.error ?? "This assessment link isn't valid.");
          return;
        }
        setInfo(data.link);
      } catch {
        if (!cancelled) setLoadError("We couldn't load this assessment. Check your connection and reload.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/assessments/public/${token}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateName: name, candidateEmail: email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error ?? "Something went wrong. Please try again.");
        return;
      }
      // Straight to their assessment, which may be an existing one if they
      // registered before — the route returns the same URL either way rather
      // than starting a second attempt.
      router.push(new URL(data.assessmentUrl).pathname);
    } catch {
      setFormError("We couldn't sign you up. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <Shell>
        <p className="text-center text-sm text-ink/40">Loading...</p>
      </Shell>
    );
  }

  if (loadError || !info) {
    return (
      <Shell>
        <div className="bg-white border border-coral/30 rounded-2xl p-7 text-center">
          <ShieldAlert size={22} className="text-coral mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">This link isn&apos;t valid</h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            {loadError ?? "This assessment link isn't valid."}
          </p>
        </div>
      </Shell>
    );
  }

  if (!info.open) {
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          <Clock size={22} className="text-ink/40 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            This assessment has closed
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">{info.closedMessage}</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="bg-white border border-line rounded-2xl p-7">
        <p className="text-xs font-semibold tracking-wide uppercase text-ink/40 mb-2">
          {info.companyName}
        </p>
        <h1 className="font-display text-2xl text-ink font-semibold mb-1">{info.title}</h1>
        <p className="text-sm text-ink/60 mb-5">
          For the <strong className="text-ink">{info.roleTitle}</strong> role &middot;{" "}
          {info.roleFamilyLabel}
        </p>

        <div className="bg-paper border border-line rounded-xl p-4 mb-5">
          <p className="text-sm text-ink/75 leading-relaxed">{info.instructions}</p>
        </div>

        <dl className="grid grid-cols-2 gap-3 mb-5 text-sm">
          <div className="border border-line rounded-xl p-3">
            <dt className="text-ink/45 text-xs mb-0.5">Time allowed</dt>
            <dd className="text-ink font-semibold">
              {Math.round(info.durationSeconds / 60)} minutes
            </dd>
          </div>
          <div className="border border-line rounded-xl p-3">
            <dt className="text-ink/45 text-xs mb-0.5">Questions</dt>
            <dd className="text-ink font-semibold">{info.questionCount}</dd>
          </div>
        </dl>

        {/* The competency list is shown to the candidate on purpose. A test
            that tells you what it assesses is one you can prepare for, and
            hiding it adds nothing but anxiety. */}
        {info.competencies.length > 0 ? (
          <div className="border border-line rounded-xl p-4 mb-5">
            <p className="text-xs font-semibold text-ink mb-1.5 flex items-center gap-1.5">
              <FileText size={12} /> What it covers
            </p>
            <ul className="text-xs text-ink/60 leading-relaxed space-y-0.5 list-disc pl-4">
              {info.competencies.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <form onSubmit={register} className="space-y-3.5">
          <div>
            <label htmlFor="name" className="block text-xs font-semibold text-ink mb-1.5">
              Your full name
            </label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
              autoComplete="name"
              className="w-full border border-line rounded-xl px-3.5 py-3 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </div>
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-ink mb-1.5">
              The email address you applied with
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              className="w-full border border-line rounded-xl px-3.5 py-3 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
            {/* Why the right address matters, stated as a practical
                consequence rather than a warning. */}
            <p className="text-xs text-ink/45 mt-1.5">
              Use the same address as your application so {info.companyName} can match this to you. We
              also email you the link so you can come back to it.
            </p>
          </div>

          {formError ? (
            <p className="text-xs text-coral flex items-start gap-1.5">
              <AlertCircle size={13} className="shrink-0 mt-px" />
              {formError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
            {submitting ? "Setting up..." : "Continue to the assessment"}
          </button>
          <p className="text-center text-xs text-ink/40">
            The timer doesn&apos;t start yet — you&apos;ll get a chance to read the instructions first.
          </p>
        </form>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <Image src="/logo.png" alt="NextLevel Hub" width={30} height={30} className="rounded-lg" />
          <span className="font-display font-bold text-lg text-ink">NextLevel Hub</span>
        </div>
        {children}
      </div>
    </main>
  );
}
