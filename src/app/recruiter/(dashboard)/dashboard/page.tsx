import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function RecruiterDashboardPage() {
  const session = await auth();
  const userId = session?.user?.id;

  const [total, pending, published, recentListings, profile] = userId
    ? await Promise.all([
        prisma.opportunity.count({ where: { submittedBy: userId } }),
        prisma.opportunity.count({ where: { submittedBy: userId, status: "PENDING" } }),
        prisma.opportunity.count({ where: { submittedBy: userId, status: "PUBLISHED" } }),
        prisma.opportunity.findMany({
          where: { submittedBy: userId },
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { _count: { select: { applications: true } } },
        }),
        prisma.profile.findUnique({ where: { userId }, select: { company: true, companyLogoUrl: true, companyVerified: true } }),
      ])
    : [0, 0, 0, [], null];

  const totalApplicants = recentListings.reduce((sum, l) => sum + l._count.applications, 0);

  return (
    <div>
      <div className="flex items-center gap-2.5 mb-1">
        <span className="w-1.5 h-1.5 rounded-full bg-gold" />
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">Recruiter Console</span>
      </div>
      <div className="flex items-center gap-3 mb-1">
        {profile?.companyLogoUrl && (
          // Arbitrary recruiter-pasted URL — deliberately not routed through
          // next/image (see next.config.js remotePatterns comment on why
          // that would reopen an SSRF/open-proxy hole).
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profile.companyLogoUrl} alt="" className="w-9 h-9 rounded-lg object-contain border border-line bg-white" />
        )}
        <h2 className="font-display text-2xl text-ink font-semibold">
          {profile?.company ? `Welcome, ${profile.company}` : "Welcome back"}
        </h2>
        {profile?.companyVerified && (
          <span className="font-mono text-[10px] uppercase tracking-wide text-teal bg-teal/10 px-2 py-1 rounded-full">Verified</span>
        )}
      </div>
      <p className="text-sm text-ink/65 mb-6">Here&apos;s how your listings are doing.</p>

      <div className="bg-ink rounded-[20px] p-6 text-white shadow-[0_30px_60px_-30px_rgba(18,32,59,0.55)] mb-8">
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-1.5">
          <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">Your Listings</span>
          <Link href="/recruiter/post-job" className="font-mono text-xs text-white/60 hover:text-white transition-colors">+ Post a job</Link>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 py-5 border-b border-white/10">
          <div>
            <div className="font-display text-[24px] sm:text-[32px] font-semibold leading-none">{published}</div>
            <div className="font-mono text-[10px] uppercase tracking-wide text-white/40 mt-1.5">Published</div>
          </div>
          <div>
            <div className="font-mono text-[16px] sm:text-[20px] font-semibold leading-none text-white/70">{pending}</div>
            <div className="font-mono text-[10px] uppercase tracking-wide text-white/40 mt-1.5">Awaiting review</div>
          </div>
          <div>
            <div className="font-mono text-[16px] sm:text-[20px] font-semibold leading-none text-white/70">{total}</div>
            <div className="font-mono text-[10px] uppercase tracking-wide text-white/40 mt-1.5">Total posted</div>
          </div>
        </div>

        <div className="grid grid-cols-[2.2fr_1fr_1fr] gap-2.5 py-3 px-1 font-mono text-[10px] uppercase tracking-[0.1em] text-white/40">
          <span>Listing</span><span>Applicants</span><span>Status</span>
        </div>

        {recentListings.length === 0 ? (
          <p className="text-sm text-white/40 py-6 text-center">No listings yet — post your first job to see it here.</p>
        ) : (
          recentListings.map((l) => (
            <Link
              key={l.id}
              href={l.applicationMethod === "INTERNAL" ? `/recruiter/applicants/${l.id}` : "/recruiter/listings"}
              className="grid grid-cols-[2.2fr_1fr_1fr] gap-2.5 py-3 px-1 items-center border-b border-white/[0.07] last:border-none hover:bg-white/[0.03] transition-colors -mx-1 px-1 rounded-lg"
            >
              <span className="font-mono text-[13px] font-medium truncate">{l.title}</span>
              <span className="font-mono text-xs text-white/75">{l._count.applications}</span>
              <span className={`font-mono text-[11.5px] font-semibold ${l.status === "PUBLISHED" ? "text-teal-light" : "text-gold"}`}>
                {l.status === "PUBLISHED" ? "Published" : l.status === "PENDING" ? "In Review" : l.status}
              </span>
            </Link>
          ))
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="bg-white border border-line rounded-2xl p-5">
          <div className="font-mono text-[11px] uppercase text-ink/50">Applicants across recent listings</div>
          <div className="font-display text-[28px] font-semibold text-ink mt-1">{totalApplicants}</div>
        </div>
        <Link href="/recruiter/analytics" className="bg-white border border-line rounded-2xl p-5 hover:border-ink/20 transition-colors flex items-center justify-between group">
          <div>
            <div className="font-mono text-[11px] uppercase text-ink/50">Full analytics</div>
            <div className="text-sm font-semibold text-ink mt-1">Views, conversion & more</div>
          </div>
          <span className="text-ink/30 group-hover:text-ink group-hover:translate-x-0.5 transition-all">→</span>
        </Link>
      </div>
    </div>
  );
}
