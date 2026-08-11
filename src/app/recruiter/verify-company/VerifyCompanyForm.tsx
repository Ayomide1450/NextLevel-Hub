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
  const [form, setForm] = useState({
    natureOfBusiness: "",
    businessAddress: "",
    cacNumber: "",
    tin: "",
    companyWebsite: "",
    companySocialUrl: "",
    submitterRole: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(alreadySubmitted && !rejected);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit() {
    if (!file) return;
    if (!form.natureOfBusiness || !form.businessAddress || !form.cacNumber || !form.submitterRole) {
      setError("Nature of business, business address, CAC number, and your role are all required.");
      return;
    }
    setSubmitting(true);
    setError("");
    const formData = new FormData();
    formData.append("file", file);
    Object.entries(form).forEach(([key, value]) => formData.append(key, value));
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
        <p className="text-ink/65 text-[15px] mb-8">
          We&apos;re reviewing {companyName ? <strong>{companyName}</strong> : "your company"}&apos;s registration document.
          You&apos;ll get an email once it&apos;s approved — usually within a business day or two.
        </p>
        <button onClick={() => signOut({ callbackUrl: "/recruiter/login" })} className="text-sm font-semibold text-ink/50 hover:text-ink">
          Log out
        </button>
      </div>
    );
  }

  const inputClass = "w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm text-left";

  return (
    <div className="text-center">
      <div className="w-14 h-14 rounded-2xl bg-ink flex items-center justify-center mx-auto mb-6">
        <ShieldCheck size={22} className="text-gold" />
      </div>
      <h1 className="font-display text-[24px] text-ink font-semibold mb-2">Verify your company</h1>
      <p className="text-ink/65 text-[15px] mb-6">
        {rejected
          ? "Your last submission wasn't approved — please review the details below and upload a clearer copy of your CAC registration document."
          : "To post jobs and manage applicants, we need to confirm your company is real. Fill in the details below and upload your CAC registration document."}
      </p>

      {error && <p className="text-xs text-coral mb-3">{error}</p>}

      <div className="space-y-3 text-left mb-4">
        <input placeholder="Nature of business *" value={form.natureOfBusiness} onChange={(e) => set("natureOfBusiness", e.target.value)} className={inputClass} />
        <input placeholder="Business address *" value={form.businessAddress} onChange={(e) => set("businessAddress", e.target.value)} className={inputClass} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input placeholder="CAC number *" value={form.cacNumber} onChange={(e) => set("cacNumber", e.target.value)} className={inputClass} />
          <input placeholder="TIN (optional)" value={form.tin} onChange={(e) => set("tin", e.target.value)} className={inputClass} />
        </div>
        <input placeholder="Your role at the company *  (e.g. HR Manager)" value={form.submitterRole} onChange={(e) => set("submitterRole", e.target.value)} className={inputClass} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input placeholder="Company website (optional)" value={form.companyWebsite} onChange={(e) => set("companyWebsite", e.target.value)} className={inputClass} />
          <input placeholder="LinkedIn / social (optional)" value={form.companySocialUrl} onChange={(e) => set("companySocialUrl", e.target.value)} className={inputClass} />
        </div>
      </div>

      <label className="block border-2 border-dashed border-line-2 rounded-2xl p-8 mb-4 cursor-pointer hover:border-ink/30 transition-colors">
        <Upload size={20} className="text-ink/40 mx-auto mb-2" />
        <span className="text-sm text-ink/65">{file ? file.name : "Click to choose your CAC document — PDF, JPG, or PNG"}</span>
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
