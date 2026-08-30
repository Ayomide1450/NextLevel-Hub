"use client";
import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import FormattedTextarea from "@/components/ui/FormattedTextarea";
import SkillsInput from "@/components/ui/SkillsInput";
import { categoryLabels } from "@/lib/opportunity-category-labels";

const CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

const emptyForm = {
  title: "", organization: "", description: "", category: "REMOTE_JOB",
  destinationCountry: "", remote: false, funding: "", deadline: "", applicationMethod: "INTERNAL", applyUrl: "", imageUrl: "",
  eligibility: "", howToApply: "", documentsNeeded: "", benefits: "",
  salaryMin: "", salaryMax: "", salaryCurrency: "", salaryPeriod: "",
};

function PostJobForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const duplicateId = searchParams.get("duplicate");
  const editId = searchParams.get("edit");
  const [form, setForm] = useState(emptyForm);
  const [requiredSkills, setRequiredSkills] = useState<string[]>([]);
  const [screeningQuestions, setScreeningQuestions] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [loadingSource, setLoadingSource] = useState(!!duplicateId || !!editId);
  const [wasPublished, setWasPublished] = useState(false);

  // Reposting an existing listing — prefill from the recruiter's own
  // submissions rather than starting from a blank form. Deadline is
  // deliberately left blank: a duplicated listing's old deadline has almost
  // certainly passed, so the recruiter should set a fresh one.
  useEffect(() => {
    if (!duplicateId) return;
    (async () => {
      try {
        const res = await fetch("/api/recruiter/opportunities");
        if (!res.ok) return;
        const data = await res.json();
        type Source = typeof emptyForm & { id: string; requiredSkills?: string[]; salaryMin: number | null; salaryMax: number | null };
        const source = (data.opportunities as Source[] | undefined)?.find((o) => o.id === duplicateId);
        if (!source) return;
        setForm({
          title: source.title || "", organization: source.organization || "", description: source.description || "",
          category: source.category || "REMOTE_JOB", destinationCountry: source.destinationCountry || "", remote: source.remote || false,
          funding: source.funding || "", deadline: "", applicationMethod: source.applicationMethod || "INTERNAL",
          applyUrl: source.applyUrl || "", imageUrl: source.imageUrl || "", eligibility: source.eligibility || "",
          howToApply: source.howToApply || "", documentsNeeded: source.documentsNeeded || "", benefits: source.benefits || "",
          salaryMin: source.salaryMin != null ? String(source.salaryMin) : "",
          salaryMax: source.salaryMax != null ? String(source.salaryMax) : "",
          salaryCurrency: source.salaryCurrency || "", salaryPeriod: source.salaryPeriod || "",
        });
        setRequiredSkills(source.requiredSkills || []);
      } finally {
        setLoadingSource(false);
      }
    })();
  }, [duplicateId]);

  // Editing an existing listing in place — prefills EVERYTHING including
  // the deadline and screening questions, unlike duplicate mode above,
  // since this is the same listing, not a fresh repost.
  useEffect(() => {
    if (!editId) return;
    (async () => {
      try {
        const res = await fetch(`/api/opportunities/${editId}`);
        if (!res.ok) return;
        type Source = typeof emptyForm & {
          id: string; status: string; requiredSkills?: string[]; salaryMin: number | null; salaryMax: number | null;
          deadline: string | null; screeningQuestions?: string[];
        };
        const source: Source = await res.json();
        setForm({
          title: source.title || "", organization: source.organization || "", description: source.description || "",
          category: source.category || "REMOTE_JOB", destinationCountry: source.destinationCountry || "", remote: source.remote || false,
          funding: source.funding || "", deadline: source.deadline ? source.deadline.slice(0, 10) : "",
          applicationMethod: source.applicationMethod || "INTERNAL",
          applyUrl: source.applyUrl || "", imageUrl: source.imageUrl || "", eligibility: source.eligibility || "",
          howToApply: source.howToApply || "", documentsNeeded: source.documentsNeeded || "", benefits: source.benefits || "",
          salaryMin: source.salaryMin != null ? String(source.salaryMin) : "",
          salaryMax: source.salaryMax != null ? String(source.salaryMax) : "",
          salaryCurrency: source.salaryCurrency || "", salaryPeriod: source.salaryPeriod || "",
        });
        setRequiredSkills(source.requiredSkills || []);
        setScreeningQuestions(source.screeningQuestions || []);
        setWasPublished(source.status === "PUBLISHED");
      } finally {
        setLoadingSource(false);
      }
    })();
  }, [editId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await fetch(editId ? `/api/recruiter/opportunities/${editId}` : "/api/recruiter/opportunities", {
      method: editId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, requiredSkills, screeningQuestions: screeningQuestions.map((q) => q.trim()).filter(Boolean) }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error || "Couldn't save this listing — please try again.");
      return;
    }
    setDone(true);
    setTimeout(() => router.push("/recruiter/listings"), 1500);
  }

  if (done) {
    return (
      <div className="max-w-xl bg-white border border-line rounded-2xl p-8 text-center">
        <h2 className="font-display text-2xl font-semibold text-ink mb-2">
          {editId && !wasPublished ? "Changes saved" : "Submitted for review"}
        </h2>
        <p className="text-sm text-ink/65">
          {editId && wasPublished
            ? "Since this listing was already live, your changes need a quick re-review before it's visible again — you'll be able to track its status on My Listings."
            : "Our team reviews every listing before it goes live — you'll be able to track its status on My Listings."}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">{editId ? "Edit listing" : "Post a job"}</h2>
      <p className="text-sm text-ink/65 mb-6">
        {editId
          ? wasPublished
            ? "This listing is already live — saving changes will send it back for a quick re-review before it's visible again."
            : "Update the details below, then save."
          : duplicateId
            ? "Reposting an existing listing — review the details below, then submit."
            : "Every listing is reviewed by our team before it goes live."}
      </p>

      <form onSubmit={handleSubmit} className="bg-white border border-line rounded-2xl p-6 grid gap-3.5">
        {loadingSource && <div className="bg-muted text-ink/60 text-sm rounded-lg px-3.5 py-2.5">{editId ? "Loading listing..." : "Loading listing to duplicate..."}</div>}
        {error && <div role="alert" aria-live="polite" className="bg-coral/10 border border-coral/30 text-coral text-sm rounded-lg px-3.5 py-2.5">{error}</div>}
        <input aria-label="Job title" placeholder="Job title" required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
        <input aria-label="Company / organization" placeholder="Company / organization" required value={form.organization} onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
        <div>
          <label htmlFor="post-job-description" className="text-xs font-semibold text-ink/70 mb-1 block">Description</label>
          <FormattedTextarea id="post-job-description" value={form.description} onChange={(v) => setForm((f) => ({ ...f, description: v }))} minHeightClass="min-h-[120px]" />
        </div>
        <select aria-label="Category" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm bg-white">
          {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabels[c] ?? c}</option>)}
        </select>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input aria-label="Destination country (optional)" placeholder="Destination country (optional)" value={form.destinationCountry} onChange={(e) => setForm((f) => ({ ...f, destinationCountry: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
          <input aria-label="Funding / salary (optional)" placeholder="Funding / salary (optional)" value={form.funding} onChange={(e) => setForm((f) => ({ ...f, funding: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Structured salary range (optional)</label>
          <p className="text-[11px] text-ink/50 mb-2">Shown as a clean range on cards, alongside the free-text funding field above.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input aria-label="Minimum salary" type="number" min="0" placeholder="Min" value={form.salaryMin} onChange={(e) => setForm((f) => ({ ...f, salaryMin: e.target.value }))} className="border border-line-2 rounded-lg px-3 py-2.5 text-sm" />
            <input aria-label="Maximum salary" type="number" min="0" placeholder="Max" value={form.salaryMax} onChange={(e) => setForm((f) => ({ ...f, salaryMax: e.target.value }))} className="border border-line-2 rounded-lg px-3 py-2.5 text-sm" />
            <select aria-label="Salary currency" value={form.salaryCurrency} onChange={(e) => setForm((f) => ({ ...f, salaryCurrency: e.target.value }))} className="border border-line-2 rounded-lg px-3 py-2.5 text-sm bg-white">
              <option value="">Currency</option>
              <option value="USD">USD</option>
              <option value="NGN">NGN</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
              <option value="CAD">CAD</option>
            </select>
            <select aria-label="Salary period" value={form.salaryPeriod} onChange={(e) => setForm((f) => ({ ...f, salaryPeriod: e.target.value }))} className="border border-line-2 rounded-lg px-3 py-2.5 text-sm bg-white">
              <option value="">Per...</option>
              <option value="YEAR">Year</option>
              <option value="MONTH">Month</option>
              <option value="HOUR">Hour</option>
              <option value="PROJECT">Project</option>
            </select>
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Required skills (optional)</label>
          <p className="text-[11px] text-ink/50 mb-2">Improves candidate match scoring — sharper than relying on the description alone.</p>
          <SkillsInput value={requiredSkills} onChange={setRequiredSkills} />
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={form.remote} onChange={(e) => setForm((f) => ({ ...f, remote: e.target.checked }))} />
          This is a remote position
        </label>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">How should candidates apply? *</label>
          <div className="flex flex-col sm:flex-row gap-3">
            <label className="flex items-center gap-2 text-sm text-ink/70 border border-line-2 rounded-lg px-3.5 py-2.5 flex-1 cursor-pointer has-[:checked]:border-ink has-[:checked]:bg-muted">
              <input type="radio" name="applicationMethod" checked={form.applicationMethod === "INTERNAL"} onChange={() => setForm((f) => ({ ...f, applicationMethod: "INTERNAL" }))} />
              On this platform (recommended)
            </label>
            <label className="flex items-center gap-2 text-sm text-ink/70 border border-line-2 rounded-lg px-3.5 py-2.5 flex-1 cursor-pointer has-[:checked]:border-ink has-[:checked]:bg-muted">
              <input type="radio" name="applicationMethod" checked={form.applicationMethod === "EXTERNAL"} onChange={() => setForm((f) => ({ ...f, applicationMethod: "EXTERNAL" }))} />
              On our own careers site
            </label>
          </div>
        </div>

        {form.applicationMethod === "INTERNAL" && (
          <div className="bg-muted/50 border border-line-2 rounded-2xl p-5">
            <label className="text-xs font-semibold text-ink/70 mb-1 block">Screening questions (optional)</label>
            <p className="text-xs text-ink/50 mb-3">Every applicant answers these before their application is submitted.</p>
            <div className="space-y-2 mb-3">
              {screeningQuestions.map((q, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-ink text-white text-[11px] font-semibold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                  <input
                    aria-label={`Screening question ${i + 1}`}
                    value={q}
                    onChange={(e) => setScreeningQuestions((qs) => qs.map((prev, idx) => (idx === i ? e.target.value : prev)))}
                    placeholder="e.g. How many years of experience do you have?"
                    className="flex-1 border border-line-2 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setScreeningQuestions((qs) => qs.filter((_, idx) => idx !== i))}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-ink/30 hover:text-coral hover:bg-coral/10 flex-shrink-0"
                    aria-label="Remove question"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setScreeningQuestions((qs) => [...qs, ""])}
              className="text-xs font-semibold text-teal flex items-center gap-1"
            >
              + Add a question
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input aria-label="Deadline (optional)" type="date" value={form.deadline} onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))} placeholder="Deadline (optional)" className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
          {form.applicationMethod === "EXTERNAL" && (
            <input aria-label="Application URL" type="url" placeholder="Application URL" required value={form.applyUrl} onChange={(e) => setForm((f) => ({ ...f, applyUrl: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
          )}
          <input aria-label="Image URL (optional)" type="url" placeholder="Image URL (optional)" value={form.imageUrl} onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))} className="border border-line-2 rounded-lg px-3.5 py-2.5 text-sm" />
        </div>
        <div>
          <label htmlFor="post-job-eligibility" className="text-xs font-semibold text-ink/70 mb-1 block">Eligibility (who can apply)</label>
          <FormattedTextarea id="post-job-eligibility" value={form.eligibility} onChange={(v) => setForm((f) => ({ ...f, eligibility: v }))} minHeightClass="min-h-[70px]" />
        </div>
        <div>
          <label htmlFor="post-job-how-to-apply" className="text-xs font-semibold text-ink/70 mb-1 block">How to apply</label>
          <FormattedTextarea id="post-job-how-to-apply" value={form.howToApply} onChange={(v) => setForm((f) => ({ ...f, howToApply: v }))} minHeightClass="min-h-[70px]" />
        </div>
        <div>
          <label htmlFor="post-job-documents" className="text-xs font-semibold text-ink/70 mb-1 block">Documents needed</label>
          <FormattedTextarea id="post-job-documents" value={form.documentsNeeded} onChange={(v) => setForm((f) => ({ ...f, documentsNeeded: v }))} minHeightClass="min-h-[70px]" />
        </div>
        <div>
          <label htmlFor="post-job-benefits" className="text-xs font-semibold text-ink/70 mb-1 block">Benefits</label>
          <FormattedTextarea id="post-job-benefits" value={form.benefits} onChange={(v) => setForm((f) => ({ ...f, benefits: v }))} minHeightClass="min-h-[70px]" />
        </div>
        <button type="submit" disabled={loading} className="bg-ink text-white rounded-lg py-3 text-sm font-semibold disabled:opacity-60">
          {loading ? "Saving..." : editId ? "Save changes" : "Submit for review"}
        </button>
      </form>
    </div>
  );
}

// useSearchParams() (used above to prefill from ?duplicate=<id>) requires a
// Suspense boundary during static generation — without this, `next build`
// fails outright (same pattern as src/app/app/cover-letters/new/page.tsx).
export default function RecruiterPostJobPage() {
  return (
    <Suspense fallback={null}>
      <PostJobForm />
    </Suspense>
  );
}
