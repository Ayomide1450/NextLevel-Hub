"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import UpgradeModal from "@/components/ui/UpgradeModal";
import { VOICES, DEFAULT_VOICE } from "@/lib/tts-voices";

const INTERVIEW_TYPES: { value: string; label: string; enabled: boolean }[] = [
  { value: "HR", label: "HR / General Screening", enabled: true },
  { value: "BEHAVIOURAL", label: "Behavioural", enabled: false },
  { value: "TECHNICAL", label: "Technical", enabled: false },
  { value: "CASE_STUDY", label: "Case Study", enabled: false },
  { value: "SCHOLARSHIP", label: "Scholarship", enabled: false },
  { value: "UNIVERSITY_ADMISSION", label: "University Admission", enabled: false },
  { value: "VISA", label: "Visa", enabled: false },
  { value: "CUSTOM_FROM_JD", label: "Custom — from job description", enabled: false },
  { value: "CUSTOM_FROM_CV", label: "Custom — from your CV", enabled: false },
];

const EXPERIENCE_LEVELS = [
  { value: "entry", label: "Entry-level" },
  { value: "mid", label: "Mid-level" },
  { value: "senior", label: "Senior" },
];

const DIFFICULTIES = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

const QUESTION_COUNTS = [4, 6, 8];

export default function NewInterviewPage() {
  const router = useRouter();
  const [type] = useState("HR"); // only enabled type in Phase 1
  const [role, setRole] = useState("");
  const [industry, setIndustry] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("mid");
  const [difficulty, setDifficulty] = useState("medium");
  const [targetQuestions, setTargetQuestions] = useState(6);
  const [voice, setVoice] = useState(DEFAULT_VOICE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/interviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, role, industry, experienceLevel, difficulty, targetQuestions, voice }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.limitReached) {
          setShowUpgradeModal(true);
        } else {
          setError(data.error || "Something went wrong.");
        }
        return;
      }

      router.push(`/app/interviews/${data.id}`);
    } catch (err) {
      setError(err instanceof TypeError ? "Your connection dropped before this could finish — check your signal and try again." : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">New voice interview</h2>
      <p className="text-ink/65 text-sm mb-6">
        This is a real spoken conversation — grant microphone access when prompted, and answer each question out loud.
      </p>

      <form onSubmit={handleSubmit} className="bg-white border border-line rounded-2xl p-6 space-y-5">
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-2 block">Interview type</label>
          <div className="grid grid-cols-2 gap-2">
            {INTERVIEW_TYPES.map((t) => (
              <div
                key={t.value}
                className={`text-sm px-3.5 py-2.5 rounded-xl border ${
                  t.value === type
                    ? "border-ink bg-ink/5 text-ink font-semibold"
                    : t.enabled
                    ? "border-line-2 text-ink/65"
                    : "border-line-2 text-ink/30 relative"
                }`}
              >
                {t.label}
                {!t.enabled && <span className="block text-[10px] uppercase tracking-wide mt-0.5">Coming soon</span>}
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Role you&apos;re practicing for</label>
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="e.g. Frontend Engineer"
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Industry (optional)</label>
          <input
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="e.g. Fintech"
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Experience level</label>
            <select
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value)}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
            >
              {EXPERIENCE_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
            >
              {DIFFICULTIES.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-ink/70 mb-2 block">Number of questions</label>
          <div className="flex gap-2">
            {QUESTION_COUNTS.map((n) => (
              <button
                type="button"
                key={n}
                onClick={() => setTargetQuestions(n)}
                className={`text-sm px-4 py-2 rounded-full border ${
                  targetQuestions === n ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-ink/70 mb-2 block">Interviewer voice</label>
          <div className="grid grid-cols-2 gap-2">
            {VOICES.map((v) => (
              <button
                type="button"
                key={v.id}
                onClick={() => setVoice(v.id)}
                className={`text-left text-sm px-3.5 py-2.5 rounded-xl border ${
                  voice === v.id ? "border-ink bg-ink/5 text-ink font-semibold" : "border-line-2 text-ink/65"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-ink/45 mt-2">
            A real AI voice reads each question aloud. If it&apos;s ever unavailable, your browser&apos;s own voice is used instead.
          </p>
        </div>

        {error && <div className="text-coral text-xs bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5">{error}</div>}

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-60"
        >
          <Sparkles size={16} />
          {loading ? "Preparing your interview..." : "Start Interview"}
        </button>
      </form>

      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        reason="You've used your free voice interview for this week. Upgrade for unlimited interviews, resume analyses, cover letters, and AI Coach messages."
      />
    </div>
  );
}
