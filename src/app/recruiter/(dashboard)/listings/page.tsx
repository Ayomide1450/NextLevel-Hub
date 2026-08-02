import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

const STATUS_STYLE: Record<string, string> = {
  PENDING: "bg-gold/10 text-gold-deep",
  PUBLISHED: "bg-teal/10 text-teal",
  REJECTED: "bg-coral/10 text-coral",
  DELETED: "bg-muted text-ink/40",
};

export default async function RecruiterListingsPage() {
  const session = await auth();
  const listings = session?.user?.id
    ? await prisma.opportunity.findMany({
        where: { submittedBy: session.user.id },
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { applications: true } } },
      })
    : [];

  const totalViews = listings.reduce((sum, l) => sum + l.views, 0);
  const totalApplicants = listings.reduce((sum, l) => sum + l._count.applications, 0);
  const liveCount = listings.filter((l) => l.status === "PUBLISHED").length;

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold">My Listings</h2>
          <p className="text-sm text-ink/65">{listings.length} posted, {liveCount} published</p>
        </div>
        <Link href="/recruiter/post-job" className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl text-center hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)] transition-all duration-300">
          + Post a job
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-3 sm:gap-4 mb-8">
        <div className="bg-white border border-line rounded-2xl p-4 sm:p-5">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase text-ink/50">Published</div>
          <div className="font-display text-xl sm:text-[28px] font-semibold text-ink mt-1">{liveCount}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-4 sm:p-5">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase text-ink/50">Total views</div>
          <div className="font-display text-xl sm:text-[28px] font-semibold text-ink mt-1">{totalViews}</div>
        </div>
        <div className="bg-white border border-line rounded-2xl p-4 sm:p-5">
          <div className="font-mono text-[10px] sm:text-[11px] uppercase text-ink/50">Applicants</div>
          <div className="font-display text-xl sm:text-[28px] font-semibold text-ink mt-1">{totalApplicants}</div>
        </div>
      </div>

      {listings.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No listings yet — post your first job.</div>
      )}

      <div className="space-y-3">
        {listings.map((l) => (
          <div key={l.id} className="bg-white border border-line rounded-2xl p-5 hover:border-ink/15 transition-colors">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <h3 className="font-semibold text-ink text-sm">{l.title}</h3>
                  <span className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md flex-shrink-0 ${STATUS_STYLE[l.status] ?? "bg-muted text-ink/50"}`}>
                    {l.status}
                  </span>
                </div>
                <p className="text-xs text-ink/50">
                  {l.organization} · {l.deadline ? `Deadline ${new Date(l.deadline).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : "No deadline"}
                </p>
                <div className="flex items-center gap-3 mt-1">
                  {(l.status === "PENDING" || l.status === "PUBLISHED") && (
                    <Link href={`/recruiter/post-job?edit=${l.id}`} className="text-[11px] font-semibold text-ink/60 hover:text-ink hover:underline">
                      Edit
                    </Link>
                  )}
                  <Link href={`/recruiter/post-job?duplicate=${l.id}`} className="text-[11px] font-semibold text-teal hover:underline">
                    Duplicate / repost
                  </Link>
                </div>
              </div>

              <div className="flex items-center gap-5 flex-shrink-0">
                <div className="text-center">
                  <div className="font-mono text-sm font-semibold text-ink">{l.views}</div>
                  <div className="font-mono text-[9.5px] uppercase text-ink/40">Views</div>
                </div>
                {l.applicationMethod === "INTERNAL" ? (
                  <Link href={`/recruiter/applicants/${l.id}`} className="text-center group">
                    <div className="font-mono text-sm font-semibold text-teal group-hover:underline">{l._count.applications}</div>
                    <div className="font-mono text-[9.5px] uppercase text-ink/40">Applicants</div>
                  </Link>
                ) : (
                  <div className="text-center">
                    <div className="font-mono text-sm font-semibold text-ink">{l.outboundClicks}</div>
                    <div className="font-mono text-[9.5px] uppercase text-ink/40">Clicks out</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
