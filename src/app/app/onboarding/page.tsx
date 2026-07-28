"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { GraduationCap } from "lucide-react";
import { COUNTRIES, EDUCATION_LEVELS, CAREER_INTERESTS } from "@/lib/options";

const steps = ["Basics", "Career interests", "Resume"];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>(["UX Design"]);
  const [fullName, setFullName] = useState("");
  const [country, setCountry] = useState("");
  const [education, setEducation] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  // True when country already came from the signup wizard — that's a
  // genuinely identical question, safe to skip. NOT used for career
  // interests: the wizard collects broad opportunity-type picks (Scholarship,
  // Remote Job, etc.) while this step collects specific career-field
  // interests (UX Design, Data Science, etc.) — different taxonomies that
  // happen to share one database field. Treating those as "already
  // answered" would be incorrect, not just redundant.
  const [countryPrefilled, setCountryPrefilled] = useState(false);

  useEffect(() => {
    fetch("/api/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((profile) => {
        if (!profile) return;
        if (profile.fullName) setFullName(profile.fullName);
        if (profile.country) {
          setCountry(profile.country);
          setCountryPrefilled(true);
        }
      })
      .catch(() => {}); // non-fatal — onboarding just proceeds with blank defaults
  }, []);

  const toggle = (i: string) => setSelected((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));

  async function handleResumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setResumeFile(file);
    setUploadingResume(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/profile/resume", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setResumeUploaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload your resume.");
      setResumeFile(null);
    } finally {
      setUploadingResume(false);
    }
  }

  async function finish() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, country, education, careerInterests: selected, completeOnboarding: true }),
      });
      if (!res.ok) throw new Error("Failed to save profile");
      router.push("/app/dashboard");
    } catch {
      setError("Couldn't save your profile. Please try again.");
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-6">
      <div className="max-w-[480px] w-full">
        <div className="flex items-center gap-2.5 font-display font-bold text-lg text-ink mb-8 justify-center">
          <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
            <GraduationCap size={16} className="text-white" />
          </span>
          NextLevel Hub
        </div>

        <div className="flex gap-2 mb-8">
          {steps.map((s, i) => (
            <div key={s} className={`flex-1 h-1.5 rounded-full ${i <= step ? "bg-gold" : "bg-line"}`} />
          ))}
        </div>

        <div className="bg-white border border-line rounded-2xl p-7">
          {step === 0 && (
            <>
              <h2 className="font-display text-xl text-ink font-semibold mb-1">Tell us about you</h2>
              <p className="text-ink/65 text-sm mb-5">This helps us find opportunities that actually fit.</p>
              <div className="space-y-3.5">
                <input
                  placeholder="Full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
                />
                <div>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
                  >
                    <option value="">Select your country</option>
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  {countryPrefilled && (
                    <p className="text-xs text-teal mt-1">Already set from signup — change it here if needed.</p>
                  )}
                </div>
                <select
                  value={education}
                  onChange={(e) => setEducation(e.target.value)}
                  className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white"
                >
                  <option value="">Select your highest qualification</option>
                  {EDUCATION_LEVELS.map((e) => (
                    <option key={e} value={e}>{e}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="font-display text-xl text-ink font-semibold mb-1">What are you interested in?</h2>
              <p className="text-ink/65 text-sm mb-5">Pick as many as apply.</p>
              <div className="flex flex-wrap gap-2">
                {CAREER_INTERESTS.map((i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => toggle(i)}
                    className={`text-sm px-3.5 py-1.5 rounded-full border-[1.5px] ${
                      selected.includes(i) ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"
                    }`}
                  >
                    {i}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="font-display text-xl text-ink font-semibold mb-1">Upload your resume</h2>
              <p className="text-ink/65 text-sm mb-5">Optional — you can add this later from your profile.</p>
              <label className="block border-2 border-dashed border-line-2 rounded-xl p-8 text-center text-sm text-ink/50 cursor-pointer hover:border-ink/30">
                <input type="file" accept=".pdf,.doc,.docx" onChange={handleResumeChange} className="hidden" />
                {uploadingResume
                  ? "Uploading..."
                  : resumeUploaded
                  ? `✓ ${resumeFile?.name} uploaded`
                  : "Drop your resume here, or click to upload"}
              </label>
              {error && (
                <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mt-4">
                  {error}
                </div>
              )}
            </>
          )}

          <div className="flex justify-between mt-7">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(step - 1)} className="text-sm font-semibold text-ink/65">Back</button>
            ) : <span />}
            {step < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl"
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                onClick={finish}
                disabled={saving}
                className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl disabled:opacity-60"
              >
                {saving ? "Saving..." : "Go to dashboard"}
              </button>
            )}
          </div>
        </div>
        {step === 2 && (
          <p className="text-center text-xs text-ink/40 mt-4">
            <button type="button" onClick={finish} disabled={saving} className="disabled:opacity-60">
              Skip for now — you can upload later
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
