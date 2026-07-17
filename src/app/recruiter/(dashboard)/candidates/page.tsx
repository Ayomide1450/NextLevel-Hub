import { prisma } from "@/lib/prisma";
import { CAREER_INTERESTS, COUNTRIES } from "@/lib/options";

export default async function RecruiterCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ interest?: string; country?: string; q?: string }>;
}) {
  const { interest, country, q } = await searchParams;

  const candidates = await prisma.profile.findMany({
    where: {
      fullName: { not: null },
      ...(interest ? { careerInterests: { has: interest } } : {}),
      ...(country ? { country } : {}),
      ...(q ? { fullName: { contains: q, mode: "insensitive" } } : {}),
    },
    take: 30,
    orderBy: { id: "desc" },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Candidates</h2>
      <p className="text-sm text-ink/60 mb-6">
        {candidates.length} match{candidates.length === 1 ? "" : "es"} — showing profile info candidates have
        shared for discovery. Contact details aren&apos;t shown directly; reach out through the platform.
      </p>

      <form className="flex flex-wrap gap-2.5 mb-6">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search by name"
          className="border border-line-2 rounded-lg px-3.5 py-2 text-sm"
        />
        <select name="interest" defaultValue={interest || ""} className="border border-line-2 rounded-lg px-3.5 py-2 text-sm bg-white">
          <option value="">Any interest</option>
          {CAREER_INTERESTS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        <select name="country" defaultValue={country || ""} className="border border-line-2 rounded-lg px-3.5 py-2 text-sm bg-white">
          <option value="">Any country</option>
          {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button type="submit" className="bg-ink text-white text-sm font-semibold px-4 py-2 rounded-lg">Filter</button>
      </form>

      {candidates.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No candidates match those filters yet.</div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        {candidates.map((c) => (
          <div key={c.id} className="bg-white border border-line rounded-2xl p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-ink text-white flex items-center justify-center font-mono text-xs font-semibold shrink-0">
                {(c.fullName ?? "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-ink text-sm truncate">{c.fullName}</div>
                <div className="text-xs text-ink/50 truncate">{c.country || "Location not set"}</div>
              </div>
            </div>
            {c.education && <div className="text-xs text-ink/60 mb-2">{c.education}</div>}
            {c.careerInterests.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {c.careerInterests.slice(0, 4).map((i) => (
                  <span key={i} className="bg-muted text-ink/60 text-[11px] px-2 py-1 rounded-md">{i}</span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
