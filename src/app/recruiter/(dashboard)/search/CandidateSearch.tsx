"use client";
import { useState } from "react";
import { Search, Send } from "lucide-react";
import { COUNTRIES, EDUCATION_LEVELS } from "@/lib/options";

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

function InviteControls({ candidate, opportunities }: { candidate: CandidateResult; opportunities: Opportunity[] }) {
  const [open, setOpen] = useState(false);
  const [opportunityId, setOpportunityId] = useState(opportunities[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<"sent" | "error" | "">("");

  async function sendInvite() {
    if (!opportunityId) return;
    setSending(true);
    setResult("");
    try {
      const res = await fetch("/api/recruiter/candidates/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateUserId: candidate.userId, opportunityId, message: message.trim() || undefined }),
      });
      setResult(res.ok ? "sent" : "error");
    } catch {
      setResult("error");
    } finally {
      setSending(false);
    }
  }

  if (opportunities.length === 0) {
    return <p className="text-xs text-ink/40">Post an internal listing first to invite candidates.</p>;
  }

  if (result === "sent") {
    return <p className="text-xs font-semibold text-teal">Invite sent ✓</p>;
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs font-semibold text-teal hover:text-teal-light"
      >
        <Send size={13} /> Invite to apply
      </button>
    );
  }

  return (
    <div className="bg-muted rounded-xl p-3.5 space-y-2.5">
      <select
        value={opportunityId}
        onChange={(e) => setOpportunityId(e.target.value)}
        className="w-full border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
      >
        {opportunities.map((o) => (
          <option key={o.id} value={o.id}>{o.title}</option>
        ))}
      </select>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Optional note — why you think they'd be a good fit"
        className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs bg-white min-h-[60px]"
      />
      {result === "error" && <p className="text-xs text-coral">Couldn&apos;t send that invite — please try again.</p>}
      <div className="flex gap-2">
        <button
          onClick={sendInvite}
          disabled={sending}
          className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
        >
          {sending ? "Sending..." : "Send invite"}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-ink/50">Cancel</button>
      </div>
    </div>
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
                <InviteControls candidate={c} opportunities={opportunities} />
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
