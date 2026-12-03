"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { Building2, Video, Mic, Clock, Eye, ShieldAlert, CheckCircle2, Loader2 } from "lucide-react";
import { readApiJson } from "@/lib/api-response";

type InviteInfo = {
  companyName: string;
  candidateFirstName: string;
  candidateEmailHint: string;
  roleTitle: string;
  targetQuestions: number;
  usable: boolean;
  state: "PENDING" | "STARTED" | "COMPLETED" | "EXPIRED" | "REVOKED";
  expiresAt: string;
  resumable: boolean;
};

// Entry flow for a candidate a company referred here. Two deliberate
// choices shape this screen:
//
// 1. It leads with context, not a code box. This person got a cold email,
//    has never heard of NextLevel Hub, and a bare "enter your code" page is
//    indistinguishable from a phishing attempt — so the company name, the
//    role, and a masked version of their own email come first.
// 2. It tells them plainly that the camera is on and the answers are
//    recorded and shared, BEFORE they enter the code. Discovering that
//    mid-interview, with the camera already live, is not consent.
export default function InviteEntryClient({ token }: { token: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // The access code normally arrives in the emailed link, so the candidate
  // just presses one button and is in. Typing a code is the fallback for
  // when an email client mangles the URL or someone retypes it by hand —
  // not the happy path. (Clicking a link from that inbox is already proof
  // they control it, which is all a separately-typed code established.)
  const codeFromLink = (searchParams.get("c") ?? "").replace(/\D/g, "").slice(0, 6);
  const hasLinkCode = codeFromLink.length === 6;

  useEffect(() => {
    fetch(`/api/interview-invite/${token}`)
      .then(async (res) => {
        const data = await readApiJson<InviteInfo & { error?: string }>(res);
        if (!res.ok) throw new Error(data.error || "This interview link isn't valid.");
        return data as InviteInfo;
      })
      .then(setInfo)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Something went wrong."));
  }, [token]);

  // Deliberately requires a click rather than verifying on page load:
  // browsers only reliably grant camera/microphone access off a real user
  // gesture, so this button is what makes the very next screen able to
  // start the camera. Auto-starting someone's webcam the instant they open
  // an email link would also be hostile even where it technically worked.
  async function begin(submittedCode: string) {
    if (submittedCode.length !== 6 || submitting) return;

    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/interview-invite/${token}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: submittedCode }),
      });
      const data = await readApiJson<{ sessionId?: string; error?: string }>(res);
      if (!res.ok || !data.sessionId) throw new Error(data.error || "Couldn't start your interview.");
      router.push(`/interview/live/${data.sessionId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setCode("");
      setSubmitting(false);
    }
  }

  function submitCode(e: React.FormEvent) {
    e.preventDefault();
    begin(code);
  }

  return (
    <main className="min-h-screen bg-paper flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <Image src="/logo.png" alt="NextLevel Hub" width={30} height={30} className="rounded-lg" />
          <span className="font-display font-bold text-lg text-ink">NextLevel Hub</span>
        </div>

        {loadError && (
          <div className="bg-white border border-coral/30 rounded-2xl p-7 text-center">
            <ShieldAlert size={22} className="text-coral mx-auto mb-3" />
            <h1 className="font-display text-xl text-ink font-semibold mb-2">This link isn&apos;t valid</h1>
            <p className="text-sm text-ink/65 leading-relaxed">{loadError}</p>
            <p className="text-sm text-ink/50 leading-relaxed mt-3">
              Check you opened the most recent invite email, or ask the company that invited you to send a new one.
            </p>
          </div>
        )}

        {!info && !loadError && (
          <p className="text-center text-sm text-ink/40">Loading your invitation...</p>
        )}

        {info && info.state === "COMPLETED" && (
          <div className="bg-white border border-line rounded-2xl p-7 text-center">
            <CheckCircle2 size={22} className="text-sage mx-auto mb-3" />
            <h1 className="font-display text-xl text-ink font-semibold mb-2">This interview has been completed</h1>
            <p className="text-sm text-ink/65 leading-relaxed">
              Your responses have been submitted to {info.companyName} for review. They will contact you directly
              regarding next steps. No further action is required from you.
            </p>
          </div>
        )}

        {info && info.state === "EXPIRED" && (
          <div className="bg-white border border-line rounded-2xl p-7 text-center">
            <Clock size={22} className="text-ink/40 mx-auto mb-3" />
            <h1 className="font-display text-xl text-ink font-semibold mb-2">This invitation has expired</h1>
            <p className="text-sm text-ink/65 leading-relaxed">
              Your interview invitation for <strong className="text-ink">{info.roleTitle}</strong> at{" "}
              <strong className="text-ink">{info.companyName}</strong> is no longer active. If you would still like to
              take part, please contact {info.companyName} to request a new invitation.
            </p>
          </div>
        )}

        {info && info.usable && (
          <div className="bg-white border border-line rounded-2xl p-7">
            {/* Mirrors the invite email's "you've been shortlisted" framing
                deliberately — a candidate who clicks through from that email
                and lands on a differently-worded page has no way to tell
                whether this is the same legitimate process. */}
            <div className="flex items-center gap-2 text-xs font-semibold text-gold-deep uppercase tracking-wide mb-3">
              <Building2 size={13} /> {info.resumable ? "Interview in progress" : "You've been shortlisted"}
            </div>

            <h1 className="font-display text-2xl text-ink font-semibold leading-snug mb-2">
              {info.resumable
                ? `Welcome back, ${info.candidateFirstName}`
                : `You have been shortlisted for ${info.roleTitle}`}
            </h1>
            <p className="text-sm text-ink/70 leading-relaxed mb-5">
              {info.resumable ? (
                <>
                  You began your interview for <strong className="text-ink">{info.roleTitle}</strong> at{" "}
                  <strong className="text-ink">{info.companyName}</strong> earlier. Entering your access code will
                  resume it from where you left off.
                </>
              ) : (
                <>
                  <strong className="text-ink">{info.companyName}</strong> has shortlisted you for the{" "}
                  <strong className="text-ink">{info.roleTitle}</strong> role and invites you to complete a first-round
                  interview. An AI interviewer will ask you {info.targetQuestions} questions specific to this role, one
                  at a time, and you will respond in your own words.
                </>
              )}
            </p>

            <div className="bg-muted rounded-xl p-4 mb-5 space-y-2.5">
              <div className="flex items-start gap-2.5 text-sm text-ink/75">
                <Video size={15} className="text-ink/40 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-ink">Your camera and microphone must remain on.</strong> Each response is
                  recorded as video and shared with {info.companyName}, together with a written transcript and an
                  AI-generated assessment.
                </span>
              </div>
              <div className="flex items-start gap-2.5 text-sm text-ink/75">
                <Mic size={15} className="text-ink/40 shrink-0 mt-0.5" />
                <span>
                  Please find a quiet place. You may re-record any response before submitting it.
                </span>
              </div>
              <div className="flex items-start gap-2.5 text-sm text-ink/75">
                <Clock size={15} className="text-ink/40 shrink-0 mt-0.5" />
                <span>Approximately 10–15 minutes. No preparation is required.</span>
              </div>
              {/* Said before they commit, not after — the same rule the
                  assessment landing card follows. A candidate is entitled to
                  know what is noted about them, and that it is observational.
                  Being told afterwards would be a trick. */}
              <div className="flex items-start gap-2.5 text-sm text-ink/75">
                <Eye size={15} className="text-ink/40 shrink-0 mt-0.5" />
                <span>
                  We note how long each answer takes, whether you leave the page, and whether you appear
                  present on camera. {info.companyName} sees this as context, never as a judgement.
                </span>
              </div>
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
                <ShieldAlert size={15} className="shrink-0 mt-0.5" />
                {error}
              </div>
            )}

            {hasLinkCode ? (
              <>
                <button
                  onClick={() => begin(codeFromLink)}
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3.5 rounded-xl disabled:opacity-50"
                >
                  {submitting && <Loader2 size={15} className="animate-spin" />}
                  {submitting
                    ? "Preparing your interview..."
                    : info.resumable
                      ? "Resume interview"
                      : "Begin interview"}
                </button>
                <p className="text-xs text-ink/45 text-center mt-2.5">
                  We&apos;ll ask for camera and microphone access on the next screen.
                </p>
              </>
            ) : (
              <form onSubmit={submitCode}>
                <label htmlFor="code" className="block text-sm font-semibold text-ink mb-1.5">
                  Enter the 6-digit access code from your invitation email
                </label>
                <p className="text-xs text-ink/45 mb-2.5">Sent to {info.candidateEmailHint}</p>
                <input
                  id="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="••••••"
                  className="w-full text-center font-mono text-2xl tracking-[0.4em] border border-line-2 rounded-xl px-4 py-3.5 mb-4 focus:outline-none focus:border-gold"
                />

                <button
                  type="submit"
                  disabled={code.length !== 6 || submitting}
                  className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3.5 rounded-xl disabled:opacity-50"
                >
                  {submitting && <Loader2 size={15} className="animate-spin" />}
                  {submitting ? "Preparing your interview..." : info.resumable ? "Resume interview" : "Begin interview"}
                </button>
              </form>
            )}

            <p className="text-xs text-ink/45 leading-relaxed mt-4">
              No NextLevel Hub account is required. Your responses are assessed with AI assistance to help{" "}
              {info.companyName} review candidates efficiently. This forms one part of their assessment only; the
              hiring decision is made by {info.companyName}. Recordings are deleted after 180 days — see our{" "}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-teal font-semibold underline">
                privacy policy
              </a>
              .
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
