"use client";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { ShieldCheck, Upload, Clock } from "lucide-react";

export default function VerifyCompanyForm({
  companyName,
  alreadySubmitted,
  rejected,
}: {
  companyName: string;
  alreadySubmitted: boolean;
  rejected: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(alreadySubmitted && !rejected);

  async function handleSubmit() {
    if (!file) return;
    setSubmitting(true);
    setError("");
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await fetch("/api/recruiter/verify-company", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      setDone(true);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="text-center">
        <div className="w-14 h-14 rounded-2xl bg-gold/15 flex items-center justify-center mx-auto mb-6">
          <Clock size={22} className="text-gold-deep" />
        </div>
        <h1 className="font-display text-[24px] text-ink font-semibold mb-2">Your verification is under review</h1>
        <p className="text-ink/60 text-[15px] mb-8">
          We&apos;re reviewing {companyName ? <strong>{companyName}</strong> : "your company"}&apos;s registration document.
          You&apos;ll get an email once it&apos;s approved — usually within a business day or two.
        </p>
        <button onClick={() => signOut({ callbackUrl: "/recruiter/login" })} className="text-sm font-semibold text-ink/50 hover:text-ink">
          Log out
        </button>
      </div>
    );
  }

  return (
    <div className="text-center">
      <div className="w-14 h-14 rounded-2xl bg-ink flex items-center justify-center mx-auto mb-6">
        <ShieldCheck size={22} className="text-gold" />
      </div>
      <h1 className="font-display text-[24px] text-ink font-semibold mb-2">Verify your company</h1>
      <p className="text-ink/60 text-[15px] mb-6">
        {rejected
          ? "Your last submission wasn't approved — please upload a clearer copy of your CAC registration document."
          : "To post jobs and manage applicants, we need to confirm your company is real. Upload your CAC registration document to get started."}
      </p>

      {error && <p className="text-xs text-coral mb-3">{error}</p>}

      <label className="block border-2 border-dashed border-line-2 rounded-2xl p-8 mb-4 cursor-pointer hover:border-ink/30 transition-colors">
        <Upload size={20} className="text-ink/40 mx-auto mb-2" />
        <span className="text-sm text-ink/60">{file ? file.name : "Click to choose a file — PDF, JPG, or PNG"}</span>
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>

      <button
        onClick={handleSubmit}
        disabled={!file || submitting}
        className="w-full bg-gold text-ink font-semibold text-sm py-3 rounded-xl disabled:opacity-50 hover:enabled:-translate-y-0.5 hover:enabled:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)] transition-all duration-300"
      >
        {submitting ? "Submitting..." : "Submit for review"}
      </button>

      <button onClick={() => signOut({ callbackUrl: "/recruiter/login" })} className="text-sm font-semibold text-ink/50 hover:text-ink mt-5 block mx-auto">
        Log out
      </button>
    </div>
  );
}
