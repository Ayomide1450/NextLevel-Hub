"use client";
import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import UpgradeModal from "@/components/ui/UpgradeModal";

const tones = ["Confident", "Formal", "Conversational"];

function CoverLetterGeneratorForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [resumeText, setResumeText] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [tone, setTone] = useState(tones[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const opportunityId = searchParams.get("opportunityId");
  const redirectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const title = searchParams.get("title");
    const org = searchParams.get("org");
    if (title && org) {
      setJobDescription(`${title} at ${org}`);
    }
  }, [searchParams]);

  useEffect(() => {
    return () => {
      if (redirectTimeout.current) clearTimeout(redirectTimeout.current);
    };
  }, []);

  async function generate() {
    setError("");
    if (!jobDescription.trim()) {
      setError("Paste a job description first.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/ai/cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeText, jobDescription, tone, opportunityId }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        if (data.limitReached) setShowUpgradeModal(true);
        return;
      }
      setPreview(data.content);
      redirectTimeout.current = setTimeout(() => router.push(`/app/cover-letters/${data.id}`), 600);
    } catch (err) {
      setError(err instanceof TypeError ? "Your connection dropped before this could finish — check your signal and try again." : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">New cover letter</h2>
      <p className="text-ink/65 text-sm mb-6">Paste a job description — AI drafts the rest.</p>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-line rounded-2xl p-5 space-y-4">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Your background (optional but recommended)</label>
            <textarea value={resumeText} onChange={(e) => setResumeText(e.target.value)} placeholder="Paste relevant resume content..." className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm min-h-[100px]" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Job description or opportunity</label>
            <textarea value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} placeholder="Paste the job description..." className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-3 text-sm min-h-[160px]" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Tone</label>
            <div className="flex gap-2">
              {tones.map((t) => (
                <button key={t} onClick={() => setTone(t)} className={`text-sm px-3.5 py-1.5 rounded-full border ${tone === t ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"}`}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          {error && <div className="text-coral text-xs">{error}</div>}
          <button onClick={generate} disabled={loading} className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60">
            {loading ? "Generating..." : "Generate cover letter"}
          </button>
        </div>

        <div className="bg-muted rounded-2xl p-6">
          {preview ? (
            <p className="text-sm text-ink whitespace-pre-wrap leading-6">{preview}</p>
          ) : (
            <div className="h-full flex items-center justify-center text-center">
              <p className="text-ink/40 text-sm max-w-[220px]">Your generated letter will appear here, then open for editing.</p>
            </div>
          )}
        </div>
      </div>

      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        reason="You've used today's free cover letter. Upgrade for unlimited cover letters, resume analyses, and AI Coach messages."
      />
    </div>
  );
}

// useSearchParams() (used above to pre-fill from an opportunity link)
// requires a Suspense boundary during static generation — without this,
// `next build` fails outright.
export default function CoverLetterGeneratorPage() {
  return (
    <Suspense fallback={null}>
      <CoverLetterGeneratorForm />
    </Suspense>
  );
}
