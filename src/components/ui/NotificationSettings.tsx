"use client";
import { useState, useEffect } from "react";

const CATEGORIES = [
  { value: "SCHOLARSHIP", label: "Scholarships" },
  { value: "REMOTE_JOB", label: "Remote Jobs" },
  { value: "JOB", label: "Jobs" },
  { value: "INTERNSHIP", label: "Internships" },
  { value: "GRANT", label: "Grants" },
  { value: "FELLOWSHIP", label: "Fellowships" },
  { value: "COMPETITION", label: "Competitions" },
  { value: "CONFERENCE", label: "Conferences" },
  { value: "FREE_TRAINING", label: "Free Courses" },
];

export default function NotificationSettings() {
  const [categories, setCategories] = useState<string[]>([]);
  const [frequency, setFrequency] = useState("WEEKLY");
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/profile/notifications")
      .then((res) => res.json())
      .then((data) => {
        setCategories(data.categories || []);
        setFrequency(data.frequency || "WEEKLY");
        setEnabled(data.enabled || false);
        setLoading(false);
      });
  }, []);

  function toggleCategory(value: string) {
    setCategories((prev) => (prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value]));
  }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    await fetch("/api/profile/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories, frequency, enabled: categories.length > 0 && enabled }),
    });
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  if (loading) return null;

  return (
    <div className="bg-white border border-line rounded-2xl p-6 mb-5">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-base font-semibold text-ink">Opportunity Alerts</h3>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="rounded border-line-2" />
          <span className="text-xs font-semibold text-ink/65">{enabled ? "On" : "Off"}</span>
        </label>
      </div>
      <p className="text-sm text-ink/50 mb-4">
        Get emailed when new opportunities match what you care about. Entirely optional — nothing is sent unless you turn this on and pick at least one category.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
        {CATEGORIES.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => toggleCategory(c.value)}
            className={`text-xs font-semibold px-3 py-2 rounded-lg border text-left ${
              categories.includes(c.value) ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="mb-4">
        <label className="text-xs font-semibold text-ink/65 mb-1.5 block">How often</label>
        <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="w-full sm:w-auto border-[1.5px] border-line-2 rounded-xl px-3 py-2 text-sm bg-white">
          <option value="WEEKLY">Weekly digest</option>
          <option value="DAILY">Daily digest</option>
          <option value="INSTANT">Instantly, as they&apos;re posted</option>
        </select>
      </div>

      <button onClick={handleSave} disabled={saving} className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60">
        {saving ? "Saving..." : saved ? "Saved ✓" : "Save preferences"}
      </button>
    </div>
  );
}
