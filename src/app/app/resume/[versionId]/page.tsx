import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

type Section = { title: string; status: "good" | "warn"; note: string };

export default async function ResumeAnalysisReportPage({ params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  const session = await auth();
  if (!session?.user?.id) return null;

  const resume = await prisma.resume.findUnique({ where: { id: versionId } });
  if (!resume || resume.userId !== session.user.id) notFound();

  const feedback = resume.feedback as { sections?: Section[]; skills?: string[] } | null;
  const sections = feedback?.sections || [];
  const skills = feedback?.skills || [];
  const score = resume.atsScore ?? 0;

  return (
    <div>
      <Link href="/app/resume" className="font-mono text-[13px] text-ink/65 font-semibold mb-6 inline-block">
        ← Back to Resume Studio
      </Link>

      <div className="flex items-center gap-6 bg-ink text-white rounded-2xl p-7 mb-7">
        <div className="w-20 h-20 rounded-full bg-gold flex items-center justify-center flex-shrink-0">
          <span className="font-display text-3xl font-bold text-ink">{score}</span>
        </div>
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wide text-white/50">ATS Score</div>
          <h2 className="font-display text-xl font-semibold mt-1">
            {score >= 80 ? "Strong — ready for most applications" : score >= 60 ? "Good — a few improvements will help" : "Needs work before applying"}
          </h2>
        </div>
      </div>

      {sections.length > 0 && (
        <>
          <h3 className="text-base font-semibold text-ink mb-3">Section-by-section feedback</h3>
          <div className="bg-white border border-line rounded-2xl overflow-hidden">
            {sections.map((s, i) => (
              <div key={s.title} className={`flex gap-3.5 px-5 py-4 ${i < sections.length - 1 ? "border-b border-line" : ""}`}>
                {s.status === "good" ? (
                  <CheckCircle2 size={18} className="text-teal flex-shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle size={18} className="text-coral flex-shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="text-sm font-semibold text-ink">{s.title}</div>
                  <div className="text-[13px] text-ink/50 mt-0.5">{s.note}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {skills.length > 0 && (
        <div className="mt-6">
          <h3 className="text-base font-semibold text-ink mb-3">Skills we found in your resume</h3>
          <div className="bg-white border border-line rounded-2xl p-5 flex flex-wrap gap-2">
            {skills.map((skill) => (
              <span key={skill} className="font-mono text-[12px] font-semibold px-3 py-1.5 rounded-full bg-teal/10 text-teal">
                {skill}
              </span>
            ))}
          </div>
          <p className="text-xs text-ink/40 mt-2">These now help power better opportunity recommendations for you.</p>
        </div>
      )}
    </div>
  );
}
