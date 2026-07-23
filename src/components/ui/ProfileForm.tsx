"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const allInterests = ["UX Design", "Data Science", "Cybersecurity", "Remote Jobs", "Scholarships", "Product Management"];

export default function ProfileForm({
  initial,
}: {
  initial: { fullName: string; country: string; education: string; careerInterests: string[] };
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(initial.fullName);
  const [country, setCountry] = useState(initial.country);
  const [education, setEducation] = useState(initial.education);
  const [interests, setInterests] = useState<string[]>(initial.careerInterests);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const toggle = (i: string) => setInterests((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));

  async function save() {
    setSaving(true);
    await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName, country, education, careerInterests: interests }),
    });
    setSaving(false);
    setSaved(true);
    router.refresh();
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="max-w-[640px]">
      <div className="bg-white border border-line rounded-2xl p-6 space-y-4 mb-5">
        <h3 className="text-base font-semibold text-ink mb-1">Personal</h3>
        <div className="grid grid-cols-2 gap-3.5">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Full name</label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Country</label>
            <input value={country} onChange={(e) => setCountry(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Highest qualification</label>
          <input value={education} onChange={(e) => setEducation(e.target.value)} className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm" />
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6">
        <h3 className="text-base font-semibold text-ink mb-3">Career interests</h3>
        <div className="flex flex-wrap gap-2">
          {allInterests.map((i) => (
            <button
              key={i}
              onClick={() => toggle(i)}
              className={`text-sm px-3.5 py-1.5 rounded-full border-[1.5px] ${interests.includes(i) ? "bg-ink text-white border-ink" : "border-line-2 text-ink/65"}`}
            >
              {i}
            </button>
          ))}
        </div>
      </div>
      <button onClick={save} disabled={saving} className="mt-5 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-60">
        {saving ? "Saving..." : saved ? "Saved ✓" : "Save profile"}
      </button>
    </div>
  );
}
