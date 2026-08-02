"use client";
import { useState } from "react";
import { Search, Bookmark } from "lucide-react";
import { COUNTRIES, EDUCATION_LEVELS } from "@/lib/options";
import InviteControls from "@/components/ui/InviteCandidateControls";

type CandidateResult = {
  userId: string;
  name: string | null;
  email: string;
  skills: string[];
  education: string | null;
  country: string | null;
  careerInterests: string[];
  distance: number | null;
};

type Opportunity = { id: string; title: string };

function SaveToPoolButton({ candidateUserId }: { candidateUserId: string }) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch("/api/recruiter/talent-pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateUserId }),
      });
      if (res.ok) setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  if (saved) return <span className="flex items-center gap-1 text-xs font-semibold text-teal"><Bookmark size={12} className="fill-teal" /> Saved</span>;

  return (
    <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 hover:text-ink disabled:opacity-50">
      <Bookmark size={13} /> {saving ? "Saving..." : "Save to talent pool"}
    </button>
  );
}

export default function CandidateSearch({ opportunities }: { opportunities: Opportunity[] }) {
  const [q, setQ] = useState("");
  const [education, setEducation] = useState("");
  const [country, setCountry] = useState("");
  const [skills, setSkills] = useState("");
  const [results, setResults] = useState<CandidateResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (education) params.set("education", education);
      if (country) params.set("country", country);
      if (skills.trim()) params.set("skills", skills.trim());
      const res = await fetch(`/api/recruiter/candidates/search?${params.toString()}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      setResults(data.results);
    } catch {
      setError("Couldn't run that search — please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <form onSubmit={runSearch} className="bg-white border border-line rounded-2xl p-5 mb-6 space-y-3">
        <div className="relative">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink/30" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Describe who you're looking for — e.g. frontend developer with React and design sense"
            className="w-full border-[1.5px] border-line-2 rounded-xl pl-10 pr-4 py-2.5 text-sm"
          />
        </div>
        <div className="grid sm:grid-cols-3 gap-2.5">
          <select value={education} onChange={(e) => setEducation(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white">
            <option value="">Any education level</option>
            {EDUCATION_LEVELS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="border border-line-2 rounded-lg px-2.5 py-2 text-xs bg-white">
            <option value="">Any country</option>
            {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            placeholder="Skills, comma-separated"
            className="border border-line-2 rounded-lg px-2.5 py-2 text-xs"
          />
        </div>
        <button type="submit" disabled={loading} className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60">
          {loading ? "Searching..." : "Search"}
        </button>
      </form>

      {error && <p className="text-coral text-sm mb-4">{error}</p>}

      {results === null ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          Search by role, skills, or free text to find candidates who&apos;ve opted in to recruiter search.
        </div>
      ) : results.length === 0 ? (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">
          No discoverable candidates match that search yet.
        </div>
      ) : (
        <div className="space-y-3">
          {results.map((c) => (
            <div key={c.userId} className="bg-white border border-line rounded-2xl p-5">
              <div className="flex justify-between items-start gap-3 mb-2">
                <div>
                  <div className="text-sm font-semibold text-ink">{c.name || "Candidate"}</div>
                  <div className="text-xs text-ink/50">{[c.education, c.country].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <SaveToPoolButton candidateUserId={c.userId} />
                  <InviteControls candidate={c} opportunities={opportunities} />
                </div>
              </div>
              {c.skills.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {c.skills.slice(0, 10).map((s) => (
                    <span key={s} className="font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-teal/10 text-teal">{s}</span>
                  ))}
                </div>
              )}
              {c.careerInterests.length > 0 && (
                <p className="text-xs text-ink/40">Interested in: {c.careerInterests.join(", ")}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
