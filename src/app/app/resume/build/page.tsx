"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Plus, Trash2, Sparkles, Download, Loader2 } from "lucide-react";

type Experience = { role: string; company: string; period: string; bullets: string };
type Education = { school: string; degree: string; period: string };
type ResumeData = {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  experience: Experience[];
  education: Education[];
  skills: string;
};

const EMPTY: ResumeData = {
  fullName: "", email: "", phone: "", location: "", summary: "",
  experience: [{ role: "", company: "", period: "", bullets: "" }],
  education: [{ school: "", degree: "", period: "" }],
  skills: "",
};

const TEMPLATES = [
  { id: "classic", label: "Classic" },
  { id: "modern", label: "Modern" },
  { id: "minimal", label: "Minimal" },
] as const;

export default function ResumeBuilderPage() {
  const [data, setData] = useState<ResumeData>(EMPTY);
  const [template, setTemplate] = useState<"classic" | "modern" | "minimal">("classic");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [improvingKey, setImprovingKey] = useState<string | null>(null);
  const [improveError, setImproveError] = useState("");

  useEffect(() => {
    fetch("/api/resume-builder")
      .then((res) => (res.ok ? res.json() : null))
      .then((resume) => {
        if (resume?.data) {
          setData(JSON.parse(resume.data));
          setTemplate(resume.template || "classic");
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      await fetch("/api/resume-builder", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, data }),
      });
      setSavedAt(Date.now());
    } finally {
      setSaving(false);
    }
  }

  async function handleImprove(key: string, text: string, onResult: (improved: string) => void) {
    if (!text.trim()) return;
    setImprovingKey(key);
    setImproveError("");
    try {
      const res = await fetch("/api/resume-builder/improve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section: key, text }),
      });
      const result = await res.json();
      if (!res.ok) {
        setImproveError(result.error || "Couldn't improve that right now.");
        return;
      }
      onResult(result.improved);
    } catch {
      setImproveError("Network error. Please try again.");
    } finally {
      setImprovingKey(null);
    }
  }

  function updateExperience(i: number, field: keyof Experience, value: string) {
    setData((d) => ({ ...d, experience: d.experience.map((e, idx) => (idx === i ? { ...e, [field]: value } : e)) }));
  }
  function updateEducation(i: number, field: keyof Education, value: string) {
    setData((d) => ({ ...d, education: d.education.map((e, idx) => (idx === i ? { ...e, [field]: value } : e)) }));
  }

  if (loading) {
    return <div className="text-sm text-ink/40 py-20 text-center">Loading your resume...</div>;
  }

  return (
    <div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #resume-preview, #resume-preview * { visibility: visible; }
          #resume-preview { position: absolute; top: 0; left: 0; width: 100%; }
        }
      `}</style>

      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4 mb-6 no-print">
        <div>
          <Link href="/app/resume" className="font-mono text-[13px] text-ink/65 font-semibold mb-2 inline-block">← Back to Resume Studio</Link>
          <h2 className="font-display text-2xl text-ink font-semibold">Resume Builder</h2>
          <p className="text-sm text-ink/65">Build a resume from scratch, pick a template, and download it as a PDF.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={handleSave} disabled={saving} className="border-[1.5px] border-line-2 text-ink font-semibold text-sm px-4 py-2.5 rounded-xl disabled:opacity-60">
            {saving ? "Saving..." : savedAt ? "Saved ✓" : "Save"}
          </button>
          <button onClick={() => window.print()} className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-4 py-2.5 rounded-xl">
            <Download size={15} /> Download PDF
          </button>
        </div>
      </div>

      <div className="flex gap-2 mb-6 no-print">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            onClick={() => setTemplate(t.id)}
            className={`text-sm font-semibold px-4 py-2 rounded-lg border-[1.5px] ${
              template === t.id ? "border-ink bg-ink text-white" : "border-line-2 text-ink/65"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {improveError && <p className="text-coral text-xs mb-4 no-print">{improveError}</p>}

      <div className="grid lg:grid-cols-[1fr_1fr] gap-6">
        {/* FORM */}
        <div className="space-y-5 no-print">
          <div className="bg-white border border-line rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-ink mb-3">Contact</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input value={data.fullName} onChange={(e) => setData((d) => ({ ...d, fullName: e.target.value }))} placeholder="Full name" className="border border-line-2 rounded-lg px-3 py-2 text-sm col-span-2" />
              <input value={data.email} onChange={(e) => setData((d) => ({ ...d, email: e.target.value }))} placeholder="Email" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
              <input value={data.phone} onChange={(e) => setData((d) => ({ ...d, phone: e.target.value }))} placeholder="Phone" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
              <input value={data.location} onChange={(e) => setData((d) => ({ ...d, location: e.target.value }))} placeholder="Location" className="border border-line-2 rounded-lg px-3 py-2 text-sm col-span-2" />
            </div>
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-sm font-semibold text-ink">Summary</h3>
              <button
                onClick={() => handleImprove("summary", data.summary, (improved) => setData((d) => ({ ...d, summary: improved })))}
                disabled={improvingKey === "summary"}
                className="flex items-center gap-1 text-xs font-semibold text-teal disabled:opacity-40"
              >
                {improvingKey === "summary" ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Improve with AI
              </button>
            </div>
            <textarea value={data.summary} onChange={(e) => setData((d) => ({ ...d, summary: e.target.value }))} placeholder="A 2-3 sentence pitch about you" className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[80px]" />
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-ink mb-3">Experience</h3>
            {data.experience.map((exp, i) => (
              <div key={i} className="mb-4 pb-4 border-b border-line last:border-none last:mb-0 last:pb-0">
                <div className="grid grid-cols-2 gap-2.5 mb-2">
                  <input value={exp.role} onChange={(e) => updateExperience(i, "role", e.target.value)} placeholder="Role" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
                  <input value={exp.company} onChange={(e) => updateExperience(i, "company", e.target.value)} placeholder="Company" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
                  <input value={exp.period} onChange={(e) => updateExperience(i, "period", e.target.value)} placeholder="e.g. 2022 - Present" className="border border-line-2 rounded-lg px-3 py-2 text-sm col-span-2" />
                </div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-xs text-ink/50">Bullet points</span>
                  <button
                    onClick={() => handleImprove(`exp-${i}`, exp.bullets, (improved) => updateExperience(i, "bullets", improved))}
                    disabled={improvingKey === `exp-${i}`}
                    className="flex items-center gap-1 text-xs font-semibold text-teal disabled:opacity-40"
                  >
                    {improvingKey === `exp-${i}` ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Improve with AI
                  </button>
                </div>
                <textarea value={exp.bullets} onChange={(e) => updateExperience(i, "bullets", e.target.value)} placeholder="One achievement per line" className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm min-h-[70px] mb-2" />
                {data.experience.length > 1 && (
                  <button onClick={() => setData((d) => ({ ...d, experience: d.experience.filter((_, idx) => idx !== i) }))} className="text-coral text-xs font-semibold flex items-center gap-1">
                    <Trash2 size={12} /> Remove
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() => setData((d) => ({ ...d, experience: [...d.experience, { role: "", company: "", period: "", bullets: "" }] }))}
              className="flex items-center gap-1.5 text-sm font-semibold text-ink/70"
            >
              <Plus size={14} /> Add role
            </button>
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-ink mb-3">Education</h3>
            {data.education.map((edu, i) => (
              <div key={i} className="mb-3 pb-3 border-b border-line last:border-none last:mb-0 last:pb-0">
                <div className="grid grid-cols-2 gap-2.5 mb-2">
                  <input value={edu.school} onChange={(e) => updateEducation(i, "school", e.target.value)} placeholder="School" className="border border-line-2 rounded-lg px-3 py-2 text-sm col-span-2" />
                  <input value={edu.degree} onChange={(e) => updateEducation(i, "degree", e.target.value)} placeholder="Degree" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
                  <input value={edu.period} onChange={(e) => updateEducation(i, "period", e.target.value)} placeholder="Year(s)" className="border border-line-2 rounded-lg px-3 py-2 text-sm" />
                </div>
                {data.education.length > 1 && (
                  <button onClick={() => setData((d) => ({ ...d, education: d.education.filter((_, idx) => idx !== i) }))} className="text-coral text-xs font-semibold flex items-center gap-1">
                    <Trash2 size={12} /> Remove
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={() => setData((d) => ({ ...d, education: [...d.education, { school: "", degree: "", period: "" }] }))}
              className="flex items-center gap-1.5 text-sm font-semibold text-ink/70"
            >
              <Plus size={14} /> Add education
            </button>
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-ink mb-3">Skills</h3>
            <input value={data.skills} onChange={(e) => setData((d) => ({ ...d, skills: e.target.value }))} placeholder="Comma-separated, e.g. Figma, SQL, Project Management" className="w-full border border-line-2 rounded-lg px-3 py-2 text-sm" />
          </div>
        </div>

        {/* LIVE PREVIEW */}
        <div>
          <div id="resume-preview" className="sticky top-6">
            <ResumePreview data={data} template={template} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ResumePreview({ data, template }: { data: ResumeData; template: "classic" | "modern" | "minimal" }) {
  const skillList = data.skills.split(",").map((s) => s.trim()).filter(Boolean);

  if (template === "modern") {
    return (
      <div className="bg-white shadow-lg mx-auto" style={{ width: "100%", maxWidth: "680px", minHeight: "880px", fontFamily: "Georgia, serif" }}>
        <div className="bg-ink text-white p-8">
          <h1 className="text-3xl font-bold">{data.fullName || "Your Name"}</h1>
          <p className="text-white/70 text-sm mt-1">{[data.email, data.phone, data.location].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="p-8">
          {data.summary && <p className="text-sm text-gray-700 leading-6 mb-6 italic">{data.summary}</p>}
          {data.experience.some((e) => e.role || e.company) && (
            <div className="mb-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gold-deep border-b-2 border-gold pb-1 mb-3">Experience</h2>
              {data.experience.map((e, i) => (
                <div key={i} className="mb-4">
                  <div className="flex justify-between text-sm font-semibold text-gray-900"><span>{e.role}</span><span className="text-gray-500 font-normal">{e.period}</span></div>
                  <div className="text-sm text-gray-600 mb-1">{e.company}</div>
                  <div className="text-sm text-gray-700 whitespace-pre-line leading-6">{e.bullets}</div>
                </div>
              ))}
            </div>
          )}
          {data.education.some((e) => e.school) && (
            <div className="mb-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gold-deep border-b-2 border-gold pb-1 mb-3">Education</h2>
              {data.education.map((e, i) => (
                <div key={i} className="flex justify-between text-sm mb-1"><span className="font-semibold text-gray-900">{e.school} — {e.degree}</span><span className="text-gray-500">{e.period}</span></div>
              ))}
            </div>
          )}
          {skillList.length > 0 && (
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-gold-deep border-b-2 border-gold pb-1 mb-3">Skills</h2>
              <div className="flex flex-wrap gap-2">{skillList.map((s) => <span key={s} className="bg-gray-100 text-xs px-2.5 py-1 rounded-md text-gray-700">{s}</span>)}</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (template === "minimal") {
    return (
      <div className="bg-white shadow-lg mx-auto p-10" style={{ width: "100%", maxWidth: "680px", minHeight: "880px", fontFamily: "Helvetica, Arial, sans-serif" }}>
        <h1 className="text-2xl font-light text-gray-900">{data.fullName || "Your Name"}</h1>
        <p className="text-gray-500 text-xs mt-1 mb-8">{[data.email, data.phone, data.location].filter(Boolean).join(" · ")}</p>
        {data.summary && <p className="text-sm text-gray-600 leading-6 mb-8">{data.summary}</p>}
        {data.experience.some((e) => e.role || e.company) && (
          <div className="mb-8">
            <h2 className="text-[11px] uppercase tracking-[0.15em] text-gray-400 mb-3">Experience</h2>
            {data.experience.map((e, i) => (
              <div key={i} className="mb-4">
                <div className="text-sm font-medium text-gray-900">{e.role}, {e.company}</div>
                <div className="text-xs text-gray-400 mb-1">{e.period}</div>
                <div className="text-sm text-gray-600 whitespace-pre-line leading-6">{e.bullets}</div>
              </div>
            ))}
          </div>
        )}
        {data.education.some((e) => e.school) && (
          <div className="mb-8">
            <h2 className="text-[11px] uppercase tracking-[0.15em] text-gray-400 mb-3">Education</h2>
            {data.education.map((e, i) => <div key={i} className="text-sm text-gray-700 mb-1">{e.degree}, {e.school} ({e.period})</div>)}
          </div>
        )}
        {skillList.length > 0 && (
          <div>
            <h2 className="text-[11px] uppercase tracking-[0.15em] text-gray-400 mb-3">Skills</h2>
            <p className="text-sm text-gray-600">{skillList.join(" · ")}</p>
          </div>
        )}
      </div>
    );
  }

  // classic
  return (
    <div className="bg-white shadow-lg mx-auto p-10" style={{ width: "100%", maxWidth: "680px", minHeight: "880px", fontFamily: "Georgia, serif" }}>
      <div className="text-center border-b-2 border-gray-800 pb-4 mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{data.fullName || "Your Name"}</h1>
        <p className="text-gray-600 text-sm mt-1">{[data.email, data.phone, data.location].filter(Boolean).join(" · ")}</p>
      </div>
      {data.summary && <p className="text-sm text-gray-700 leading-6 mb-6 text-center">{data.summary}</p>}
      {data.experience.some((e) => e.role || e.company) && (
        <div className="mb-6">
          <h2 className="text-sm font-bold uppercase text-gray-900 border-b border-gray-300 pb-1 mb-3">Experience</h2>
          {data.experience.map((e, i) => (
            <div key={i} className="mb-4">
              <div className="flex justify-between text-sm font-bold text-gray-900"><span>{e.role} — {e.company}</span><span className="font-normal">{e.period}</span></div>
              <div className="text-sm text-gray-700 whitespace-pre-line leading-6 mt-1">{e.bullets}</div>
            </div>
          ))}
        </div>
      )}
      {data.education.some((e) => e.school) && (
        <div className="mb-6">
          <h2 className="text-sm font-bold uppercase text-gray-900 border-b border-gray-300 pb-1 mb-3">Education</h2>
          {data.education.map((e, i) => (
            <div key={i} className="flex justify-between text-sm mb-1"><span className="font-bold text-gray-900">{e.school}, {e.degree}</span><span>{e.period}</span></div>
          ))}
        </div>
      )}
      {skillList.length > 0 && (
        <div>
          <h2 className="text-sm font-bold uppercase text-gray-900 border-b border-gray-300 pb-1 mb-3">Skills</h2>
          <p className="text-sm text-gray-700">{skillList.join(", ")}</p>
        </div>
      )}
    </div>
  );
}
