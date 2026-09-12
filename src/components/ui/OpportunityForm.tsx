"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import FormattedTextarea from "@/components/ui/FormattedTextarea";
import SkillsInput from "@/components/ui/SkillsInput";
import { saveDraft, loadDraft, clearDraft } from "@/lib/form-draft";

const categories = [
  "SCHOLARSHIP",
  "REMOTE_JOB",
  "JOB",
  "INTERNSHIP",
  "GRANT",
  "FELLOWSHIP",
  "COMPETITION",
  "CONFERENCE",
  "FREE_TRAINING",
  "PAID_TRAINING",
  "UNITED_NATIONS",
  "LEADERSHIP_PROGRAM",
];

type Initial = {
  id?: string;
  title?: string;
  organization?: string;
  description?: string;
  category?: string;
  destinationCountry?: string;
  remote?: boolean;
  funding?: string;
  deadline?: string;
  applicationMethod?: string;
  applyUrl?: string;
  imageUrl?: string;
  eligibility?: string;
  howToApply?: string;
  documentsNeeded?: string;
  benefits?: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string;
  salaryPeriod?: string;
  requiredSkills?: string[];
  eligibleCountries?: string[];
  tags?: string[];
};

function buildFormState(initial: Initial) {
  return {
    title: initial.title || "",
    organization: initial.organization || "",
    description: initial.description || "",
    category: initial.category || categories[0],
    destinationCountry: initial.destinationCountry || "",
    remote: initial.remote || false,
    funding: initial.funding || "",
    deadline: initial.deadline ? initial.deadline.slice(0, 10) : "",
    applicationMethod: initial.applicationMethod || "EXTERNAL",
    applyUrl: initial.applyUrl || "",
    imageUrl: initial.imageUrl || "",
    eligibility: initial.eligibility || "",
    howToApply: initial.howToApply || "",
    documentsNeeded: initial.documentsNeeded || "",
    benefits: initial.benefits || "",
    salaryMin: initial.salaryMin != null ? String(initial.salaryMin) : "",
    salaryMax: initial.salaryMax != null ? String(initial.salaryMax) : "",
    salaryCurrency: initial.salaryCurrency || "",
    salaryPeriod: initial.salaryPeriod || "",
    requiredSkills: initial.requiredSkills || [],
    eligibleCountries: initial.eligibleCountries || [],
    tags: initial.tags || [],
  };
}

export default function OpportunityForm({
  initial = {},
}: {
  initial?: Initial;
}) {
  const router = useRouter();
  const [form, setForm] = useState(() => buildFormState(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [rewriting, setRewriting] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [rewriteError, setRewriteError] = useState("");
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [resuming, setResuming] = useState(false);
  const hasResumedRef = useRef(false);

  // Scoped to this exact record (a specific opportunity id, or "new") so a
  // draft never bleeds into a different opportunity's edit form.
  const draftKey = `opportunity_${initial.id ?? "new"}`;

  // Restore any unsaved draft on mount — covers both "closed the tab by
  // accident" and, more importantly, "the previous submit hit a 401/403,
  // got redirected to /admin/login, and is now back here." A draft's
  // `resume` flag is only ever set in that second case (see submit() below),
  // so finding it true here means this mount IS that return trip: replay
  // the submit automatically instead of making them fill the form again and
  // click Save a second time.
  useEffect(() => {
    const draft = loadDraft<ReturnType<typeof buildFormState>>(draftKey);
    if (!draft) return;
    // Merge over fresh defaults rather than replacing wholesale — a draft
    // saved before a new field existed (e.g. eligibleCountries) otherwise
    // restores with that key simply missing, and SkillsInput/etc. crash
    // calling .length on undefined. Merging guarantees every key the
    // current form shape expects is always present, old draft or not.
    const mergedData = { ...buildFormState(initial), ...draft.data };
    setForm(mergedData);
    setRestoredDraft(true);
    if (draft.resume && !hasResumedRef.current) {
      hasResumedRef.current = true;
      // Clear the resume flag right away so a retry that fails again for a
      // real reason (still-invalid data, etc.) doesn't loop forever.
      saveDraft(draftKey, mergedData, { resume: false });
      setResuming(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-retry the submit once the restored draft has actually landed in state.
  useEffect(() => {
    if (resuming) submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resuming]);

  // Debounced autosave — keeps the draft current while typing so a session
  // expiry (or an accidental tab close) never costs the admin their work.
  useEffect(() => {
    const timeout = setTimeout(() => saveDraft(draftKey, form), 800);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function discardDraft() {
    clearDraft(draftKey);
    setForm(buildFormState(initial));
    setRestoredDraft(false);
  }

  async function handleGenerateImage() {
    if (!form.title || !form.organization) {
      setError(
        "Add a title and organization first — the image is generated to match them."
      );
      return;
    }
    setGeneratingImage(true);
    setError("");
    try {
      const res = await fetch("/api/admin/generate-opportunity-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          organization: form.organization,
          category: form.category,
        }),
      });

      if (!res.ok) {
        let message = `Couldn't generate an image (${res.status}).`;
        try {
          const data = await res.json();
          if (data.error) message = data.error;
        } catch {
          // response wasn't JSON at all — the generic status-based message above stands
        }
        throw new Error(message);
      }

      const data = await res.json();
      set("imageUrl", data.imageUrl);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn't generate an image."
      );
    } finally {
      setGeneratingImage(false);
    }
  }

  async function handleRewrite() {
    setRewriting(true);
    setRewriteError("");
    try {
      const res = await fetch("/api/admin/opportunities/rewrite-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: form.description }),
      });

      if (!res.ok) {
        let message = `Rewrite failed (${res.status}).`;
        try {
          const data = await res.json();
          if (data.error) message = data.error;
        } catch {
          // response wasn't JSON at all — the generic status-based message above stands
        }
        setRewriteError(message);
        return;
      }

      const data = await res.json();
      set("description", data.rewritten);
    } catch {
      setRewriteError("Network error. Please try again.");
    } finally {
      setRewriting(false);
    }
  }

  async function submit() {
    setError("");
    setResuming(false);
    if (!form.title || !form.organization || !form.description) {
      setError("Please fill in all required fields.");
      return;
    }
    if (form.applicationMethod === "EXTERNAL" && !form.applyUrl) {
      setError(
        "An official application link is required for External opportunities."
      );
      return;
    }
    setSaving(true);

    const url = initial.id
      ? `/api/opportunities/${initial.id}`
      : "/api/admin/opportunities";
    const method = initial.id ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, deadline: form.deadline || null }),
    });

    if (res.status === 401 || res.status === 403) {
      // The admin session expired (or was never valid) mid-edit. The form
      // contents are what actually matters here, not this one request —
      // save them as a resumable draft and send the admin to log back in.
      // The restore effect above replays this exact submit automatically
      // once they're back on this page, so nothing typed is lost and
      // nothing needs to be clicked twice.
      saveDraft(draftKey, form, { resume: true });
      setSaving(false);
      setError("Your session expired. Taking you to log in — your changes are saved and will resume automatically.");
      router.push(`/admin/login?callbackUrl=${encodeURIComponent(window.location.pathname)}`);
      return;
    }

    setSaving(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Something went wrong.");
      return;
    }
    clearDraft(draftKey);
    router.push("/admin/opportunities");
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 max-w-[640px] space-y-4">
      {resuming && (
        <div className="bg-teal/10 border border-teal/30 text-teal text-[13px] rounded-lg px-3.5 py-2.5">
          Session renewed — resubmitting your opportunity now...
        </div>
      )}
      {restoredDraft && !resuming && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-200 text-amber-900 text-[13px] rounded-lg px-3.5 py-2.5">
          <span>We restored your unsaved changes to this form.</span>
          <button
            type="button"
            onClick={discardDraft}
            className="font-semibold underline shrink-0"
          >
            Discard
          </button>
        </div>
      )}
      {error && (
        <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5">
          {error}
        </div>
      )}

      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Title *
        </label>
        <input
          value={form.title}
          onChange={(e) => set("title", e.target.value)}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Organization *
        </label>
        <input
          value={form.organization}
          onChange={(e) => set("organization", e.target.value)}
          className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
        />
      </div>
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-semibold text-ink/70">
            Description *
          </label>
          <button
            type="button"
            onClick={handleRewrite}
            disabled={rewriting || form.description.trim().length < 20}
            className="flex items-center gap-1.5 text-xs font-semibold text-teal disabled:opacity-40"
          >
            <Sparkles size={13} />
            {rewriting ? "Rewriting..." : "Rewrite with AI"}
          </button>
        </div>
        <p className="text-[11px] text-ink/40 mb-1.5">
          Paste the source text, then click Rewrite — restructures the
          wording/grammar and adds <strong>bold</strong> on key facts, so it
          doesn&apos;t read as a copy. Use **bold** and *italic* and &quot;-
          &quot; for bullet points — these render formatted on the live listing.
        </p>
        {rewriteError && (
          <p className="text-xs text-coral mb-1.5">{rewriteError}</p>
        )}
        <FormattedTextarea
          value={form.description}
          onChange={(v) => set("description", v)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Category
          </label>
          <select
            value={form.category}
            onChange={(e) => set("category", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Funding
          </label>
          <input
            value={form.funding}
            onChange={(e) => set("funding", e.target.value)}
            placeholder="Fully Funded / Paid / Unpaid"
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Structured salary range (optional)
        </label>
        <p className="text-[11px] text-ink/40 mb-1.5">Shown as a clean range on cards, alongside the free-text Funding field above.</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <input
            type="number"
            min="0"
            placeholder="Min"
            value={form.salaryMin}
            onChange={(e) => set("salaryMin", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm"
          />
          <input
            type="number"
            min="0"
            placeholder="Max"
            value={form.salaryMax}
            onChange={(e) => set("salaryMax", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm"
          />
          <select
            value={form.salaryCurrency}
            onChange={(e) => set("salaryCurrency", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
          >
            <option value="">Currency</option>
            <option value="USD">USD</option>
            <option value="NGN">NGN</option>
            <option value="GBP">GBP</option>
            <option value="EUR">EUR</option>
            <option value="CAD">CAD</option>
          </select>
          <select
            value={form.salaryPeriod}
            onChange={(e) => set("salaryPeriod", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-3 py-2.5 text-sm bg-white"
          >
            <option value="">Per...</option>
            <option value="YEAR">Year</option>
            <option value="MONTH">Month</option>
            <option value="HOUR">Hour</option>
            <option value="PROJECT">Project</option>
          </select>
        </div>
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Required skills (optional)
        </label>
        <SkillsInput value={form.requiredSkills} onChange={(skills) => set("requiredSkills", skills)} />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Tags (optional)
        </label>
        <SkillsInput
          value={form.tags}
          onChange={(tags) => set("tags", tags)}
          placeholder="e.g. remote, fully-funded, undergraduate — press Enter to add"
          ariaLabel="Add a tag"
        />
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Destination country
          </label>
          <p className="text-[11px] text-ink/40 mb-1.5">Where this opportunity is based/hosted — not who&apos;s eligible to apply (see Eligible countries below).</p>
          <input
            value={form.destinationCountry}
            onChange={(e) => set("destinationCountry", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Deadline (leave blank if none — e.g. ongoing training)
          </label>
          <input
            type="date"
            value={form.deadline}
            onChange={(e) => set("deadline", e.target.value)}
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={form.remote}
          onChange={(e) => set("remote", e.target.checked)}
          className="accent-ink"
        />
        Remote
      </label>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Eligibility — who can apply (education level, age, etc.)
        </label>
        <FormattedTextarea
          value={form.eligibility}
          onChange={(v) => set("eligibility", v)}
          minHeightClass="min-h-[80px]"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Eligible countries (optional — leave blank if open to any/unspecified)
        </label>
        <SkillsInput
          value={form.eligibleCountries}
          onChange={(countries) => set("eligibleCountries", countries)}
          placeholder="e.g. Nigeria, Kenya, South Africa — press Enter to add"
          ariaLabel="Add an eligible country"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          How to apply — the actual steps
        </label>
        <FormattedTextarea
          value={form.howToApply}
          onChange={(v) => set("howToApply", v)}
          minHeightClass="min-h-[80px]"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Documents needed (e.g. transcript, passport, recommendation letters)
        </label>
        <FormattedTextarea
          value={form.documentsNeeded}
          onChange={(v) => set("documentsNeeded", v)}
          minHeightClass="min-h-[80px]"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Benefits — what winning/being accepted actually includes
        </label>
        <FormattedTextarea
          value={form.benefits}
          onChange={(v) => set("benefits", v)}
          minHeightClass="min-h-[80px]"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Image URL (optional — shown on cards and the detail page)
        </label>
        <div className="flex gap-2">
          <input
            value={form.imageUrl}
            onChange={(e) => set("imageUrl", e.target.value)}
            placeholder="https://..."
            className="flex-1 border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
          <button
            type="button"
            onClick={handleGenerateImage}
            disabled={generatingImage}
            className="flex items-center gap-1.5 px-3.5 border-[1.5px] border-line-2 rounded-xl text-sm font-semibold text-ink/70 hover:border-ink hover:text-ink transition disabled:opacity-60 shrink-0"
          >
            <Sparkles size={14} />
            {generatingImage ? "Generating..." : "Generate with AI"}
          </button>
        </div>
        {form.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- a quick admin-only preview thumbnail, not worth next/image's optimization overhead for this
          <img
            src={form.imageUrl}
            alt={form.title ? `Preview of cover image for ${form.title}` : "Preview of opportunity cover image"}
            className="mt-2 w-full h-28 object-cover rounded-xl border border-line"
          />
        )}
      </div>
      <div>
        <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
          Application method *
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <label className="flex items-center gap-2 text-sm text-ink/70 border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 flex-1 cursor-pointer has-[:checked]:border-ink has-[:checked]:bg-muted">
            <input
              type="radio"
              name="applicationMethod"
              checked={form.applicationMethod === "EXTERNAL"}
              onChange={() => set("applicationMethod", "EXTERNAL")}
            />
            External — applicants go to the official site
          </label>
          <label className="flex items-center gap-2 text-sm text-ink/70 border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 flex-1 cursor-pointer has-[:checked]:border-ink has-[:checked]:bg-muted">
            <input
              type="radio"
              name="applicationMethod"
              checked={form.applicationMethod === "INTERNAL"}
              onChange={() => set("applicationMethod", "INTERNAL")}
            />
            Internal — applicants apply on this platform
          </label>
        </div>
      </div>
      {form.applicationMethod === "EXTERNAL" && (
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Apply URL *
          </label>
          <input
            value={form.applyUrl}
            onChange={(e) => set("applyUrl", e.target.value)}
            placeholder="https://..."
            className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
          />
        </div>
      )}

      <button
        onClick={submit}
        disabled={saving || resuming}
        className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60"
      >
        {resuming
          ? "Resuming..."
          : saving
            ? "Saving..."
            : initial.id
              ? "Save changes"
              : "Create opportunity"}
      </button>
    </div>
  );
}
