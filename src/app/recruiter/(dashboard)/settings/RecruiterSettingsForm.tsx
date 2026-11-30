"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Check } from "lucide-react";

export default function RecruiterSettingsForm({
  company,
  companyLogoUrl,
  companyReplyToEmail,
}: {
  company: string;
  companyLogoUrl: string;
  companyReplyToEmail: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState({ company, companyLogoUrl, companyReplyToEmail });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleSave() {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error();
      setSaved(true);
      router.refresh();
    } catch {
      setError("Couldn't save your changes — please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    await fetch("/api/account", { method: "DELETE" });
    await signOut({ callbackUrl: "/" });
  }

  return (
    <>
      <div className="bg-white border border-line rounded-2xl p-6 mb-5">
        <h3 className="text-base font-semibold text-ink mb-1">Company</h3>
        <p className="text-sm text-ink/50 mb-4">Shown on your dashboard and job postings.</p>
        <div className="space-y-3.5">
          <div>
            <label htmlFor="settings-company" className="text-xs font-semibold text-ink/70 mb-1.5 block">Company name</label>
            <input
              id="settings-company"
              value={form.company}
              onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
              placeholder="Your company name"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="settings-company-logo" className="text-xs font-semibold text-ink/70 mb-1.5 block">Company logo URL</label>
            <input
              id="settings-company-logo"
              type="url"
              value={form.companyLogoUrl}
              onChange={(e) => setForm((f) => ({ ...f, companyLogoUrl: e.target.value }))}
              placeholder="https://yoursite.com/logo.png"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="settings-reply-to" className="text-xs font-semibold text-ink/70 mb-1.5 block">
              Hiring inbox (candidate replies)
            </label>
            <input
              id="settings-reply-to"
              type="email"
              value={form.companyReplyToEmail}
              onChange={(e) => setForm((f) => ({ ...f, companyReplyToEmail: e.target.value }))}
              placeholder="hello@yourcompany.com"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
            <p className="text-xs text-ink/45 mt-1.5">
              When you email a candidate from an interview &mdash; moving them forward or turning them down &mdash;
              it goes out under your company&apos;s name and replies land here. Leave blank to use your own account
              email.
            </p>
          </div>
        </div>
        {error && <p role="alert" aria-live="polite" className="text-coral text-[13px] mt-3">{error}</p>}
        <button
          onClick={handleSave}
          disabled={saving}
          className="mt-4 bg-ink text-white font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60 inline-flex items-center gap-1.5"
        >
          {saving ? "Saving..." : saved ? (<><Check size={14} /> Saved</>) : "Save changes"}
        </button>
      </div>

      <div className="bg-white border border-coral/30 rounded-2xl p-6">
        <h3 className="text-base font-semibold text-coral mb-2">Danger zone</h3>
        <p className="text-sm text-ink/50 mb-3">
          Deleting your recruiter account is permanent — your listings, applicant records, and account are all removed.
        </p>
        {!confirming ? (
          <button onClick={() => setConfirming(true)} className="text-coral text-sm font-semibold">
            Delete my account
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button onClick={handleDelete} disabled={deleting} className="bg-coral text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-60">
              {deleting ? "Deleting..." : "Yes, permanently delete"}
            </button>
            <button onClick={() => setConfirming(false)} className="text-sm text-ink/50 font-semibold">
              Cancel
            </button>
          </div>
        )}
      </div>
    </>
  );
}
