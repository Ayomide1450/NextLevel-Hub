"use client";
import { useState } from "react";

export default function CareerApplyForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleType, setRoleType] = useState("JOB");
  const [message, setMessage] = useState("");
  const [resumeUrl, setResumeUrl] = useState("");
  const [coverLetter, setCoverLetter] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [personalWebsite, setPersonalWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/careers/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, email, roleType, message,
          resumeUrl: resumeUrl || undefined,
          coverLetter: coverLetter || undefined,
          portfolioUrl: portfolioUrl || undefined,
          linkedinUrl: linkedinUrl || undefined,
          githubUrl: githubUrl || undefined,
          personalWebsite: personalWebsite || undefined,
        }),
      });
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
      <div className="bg-teal/5 border border-teal/20 rounded-2xl p-6 text-center">
        <p className="text-ink font-semibold text-sm mb-1">Thanks — we&apos;ve got it.</p>
        <p className="text-ink/65 text-sm">Check your email for confirmation. We review these personally.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && <p role="alert" aria-live="polite" className="text-xs text-coral">{error}</p>}
      <input aria-label="Your name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
      <input aria-label="Your email" autoComplete="email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
      <select aria-label="Role type" value={roleType} onChange={(e) => setRoleType(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm bg-white">
        <option value="JOB">Job</option>
        <option value="INTERNSHIP">Internship</option>
        <option value="VOLUNTEER">Volunteer</option>
      </select>
      <textarea aria-label="Tell us why you'd be a good fit" required value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Tell us why you'd be a good fit" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm min-h-[90px]" />
      <textarea aria-label="Cover letter (optional)" value={coverLetter} onChange={(e) => setCoverLetter(e.target.value)} placeholder="Cover letter (optional)" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm min-h-[90px]" />

      <div className="grid sm:grid-cols-2 gap-3">
        <input aria-label="Resume link" type="url" value={resumeUrl} onChange={(e) => setResumeUrl(e.target.value)} placeholder="Resume link" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
        <input aria-label="Portfolio link" type="url" value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} placeholder="Portfolio link" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
        <input aria-label="LinkedIn URL" type="url" value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="LinkedIn URL" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
        <input aria-label="GitHub URL" type="url" value={githubUrl} onChange={(e) => setGithubUrl(e.target.value)} placeholder="GitHub URL" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
      </div>
      <input aria-label="Personal website (optional)" type="url" value={personalWebsite} onChange={(e) => setPersonalWebsite(e.target.value)} placeholder="Personal website (optional)" className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />

      <button
        type="submit"
        disabled={submitting}
        className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60 hover:enabled:-translate-y-0.5 hover:enabled:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)] transition-all duration-300"
      >
        {submitting ? "Sending..." : "Send application"}
      </button>
    </form>
  );
}
