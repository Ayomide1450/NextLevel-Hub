"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import FormattedTextarea from "@/components/ui/FormattedTextarea";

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
  country?: string;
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
};

export default function OpportunityForm({
  initial = {},
}: {
  initial?: Initial;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    title: initial.title || "",
    organization: initial.organization || "",
    description: initial.description || "",
    category: initial.category || categories[0],
    country: initial.country || "",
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
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [rewriting, setRewriting] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [rewriteError, setRewriteError] = useState("");

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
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

    setSaving(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Something went wrong.");
      return;
    }
    router.push("/admin/opportunities");
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-6 max-w-[640px] space-y-4">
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
      <div className="grid grid-cols-2 gap-3.5">
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">
            Country
          </label>
          <input
            value={form.country}
            onChange={(e) => set("country", e.target.value)}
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
          Eligibility — who can apply (countries, education level, age, etc.)
        </label>
        <FormattedTextarea
          value={form.eligibility}
          onChange={(v) => set("eligibility", v)}
          minHeightClass="min-h-[80px]"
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
            alt=""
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
        disabled={saving}
        className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60"
      >
        {saving
          ? "Saving..."
          : initial.id
            ? "Save changes"
            : "Create opportunity"}
      </button>
    </div>
  );
}
