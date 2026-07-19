import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

const STATUS_STYLE: Record<string, string> = {
  PENDING: "bg-gold/10 text-gold",
  PUBLISHED: "bg-teal/10 text-teal",
  REJECTED: "bg-coral/10 text-coral",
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

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="font-display text-2xl text-ink font-semibold">My Listings</h2>
          <p className="text-sm text-ink/60">{listings.length} submitted</p>
        </div>
        <Link href="/recruiter/post-job" className="bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl">+ Post a job</Link>
      </div>

      {listings.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">No listings yet — post your first job.</div>
      )}

      <div className="space-y-3">
        {listings.map((l) => (
          <div key={l.id} className="bg-white border border-line rounded-2xl p-5 flex justify-between items-center">
            <div>
              <h3 className="font-semibold text-ink text-sm">{l.title}</h3>
              <p className="text-xs text-ink/50">{l.organization} · {l.deadline ? `Deadline ${new Date(l.deadline).toLocaleDateString()}` : "No deadline"}</p>
            </div>
            <div className="flex items-center gap-3">
              {l.status === "PUBLISHED" && l.applicationMethod === "INTERNAL" && (
                <Link href={`/recruiter/applicants/${l.id}`} className="text-teal text-xs font-semibold">
                  {l._count.applications} applicant{l._count.applications === 1 ? "" : "s"} →
                </Link>
              )}
              {l.status === "PUBLISHED" && l.applicationMethod === "EXTERNAL" && (
                <span className="text-xs text-ink/40">{l.outboundClicks} outbound click{l.outboundClicks === 1 ? "" : "s"}</span>
              )}
              <span className={`font-mono text-[10px] font-semibold px-2.5 py-1 rounded-md ${STATUS_STYLE[l.status] ?? "bg-muted text-ink/50"}`}>
                {l.status}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
