import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import DeparturesBoard from "@/components/ui/DeparturesBoard";
import { semanticSearchOpportunities } from "@/lib/vector-search";
import StatCard from "@/components/ui/StatCard";
import { MessageCircle } from "lucide-react";
import { reconcileStalePaymentsForUser } from "@/lib/payment-reconcile";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import MotionTap from "@/components/ui/MotionTap";
import AnimatedProgressBar from "@/components/ui/AnimatedProgressBar";

function daysUntil(d: Date | null): number | null {
  if (!d) return null;
  return Math.ceil((d.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}
function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const tagTone: Record<string, string> = {
  INTERESTED: "bg-teal/10 text-teal", PREPARING: "bg-coral/10 text-coral", APPLIED: "bg-teal/10 text-teal",
  ASSESSMENT: "bg-gold/15 text-gold-deep", INTERVIEW: "bg-gold/15 text-gold-deep",
  OFFER: "bg-teal/10 text-teal", REJECTED: "bg-coral/10 text-coral", ACCEPTED: "bg-teal/10 text-teal",
};

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const userId = session.user.id;
  const firstName = session.user.name?.split(" ")[0] || "there";

  // Cron-independent safety net (see /app/upgrade for the fuller
  // explanation) — the dashboard is the most-visited page, so reconciling
  // any stuck-PENDING payment here too catches it fast even if the user
  // never goes back to /app/upgrade specifically. Fire-and-forget rather
  // than awaited (unlike /app/upgrade): this page doesn't render premium
  // status itself, so there's nothing here that needs to wait on it.
  reconcileStalePaymentsForUser(userId).catch((err) => console.error("Dashboard payment reconciliation failed:", err));

  const [applications, savedCount, profile] = await Promise.all([
    prisma.application.findMany({ where: { userId }, include: { opportunity: true }, orderBy: { updatedAt: "desc" }, take: 3 }),
    prisma.savedOpportunity.count({ where: { userId } }),
    prisma.profile.findUnique({ where: { userId } }),
  ]);

  // First-login nudge: dashboard is where every login (credentials or
  // OAuth) actually lands, so this is the one place that reliably catches
  // a new user regardless of how they signed up — NextAuth's own
  // pages.newUser redirect only fires for OAuth sign-ins that go through
  // the adapter's createUser, not for our own Credentials registration flow.
  // onboardingCompletedAt is set once the wizard is finished or explicitly
  // skipped (see /app/onboarding), so this only ever fires once per account.
  if (!profile?.onboardingCompletedAt) redirect("/app/onboarding");

  // Real skill-based recommendations when we have them — reuses the same
  // pgvector semantic search already built for the main search bar, just
  // fed the person's own extracted skills as the query instead of typed
  // text. Falls back to soonest-deadline (the original behavior) if they
  // haven't run a resume analysis yet, so this never shows an empty section.
  const skillMatchIds = profile?.skills?.length
    ? (await semanticSearchOpportunities(profile.skills.join(", "), 3).catch(() => [])).map((r) => r.id)
    : [];

  const recommendedRaw =
    skillMatchIds.length > 0
      ? await prisma.opportunity.findMany({ where: { id: { in: skillMatchIds } } })
      : await prisma.opportunity.findMany({
          where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          orderBy: { deadline: "asc" },
          take: 3,
        });

  const recommended =
    skillMatchIds.length > 0
      ? skillMatchIds.map((id) => recommendedRaw.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => Boolean(o))
      : recommendedRaw;

  const totalApplications = await prisma.application.count({ where: { userId } });
  const upcomingDeadlines = await prisma.application.findMany({
    where: { userId, opportunity: { deadline: { gte: new Date() } } },
    include: { opportunity: true },
    orderBy: { opportunity: { deadline: "asc" } },
    take: 3,
  });

  const profileFields = [
    profile?.fullName,
    profile?.gender,
    profile?.phone,
    profile?.country,
    profile?.education,
    profile?.careerInterests?.length,
    profile?.resumeUrl,
  ];
  const profileCompletion = Math.round((profileFields.filter(Boolean).length / profileFields.length) * 100);

  const recommendedRows = recommended.map((o) => {
    const days = daysUntil(o.deadline);
    return {
      id: o.id,
      dest: o.title,
      org: `${o.organization}${o.destinationCountry ? ` · ${o.destinationCountry}` : o.remote ? " · Remote" : ""}`,
      type: o.category.replace("_", " "),
      closes: days === null ? "No deadline" : `${days} days`,
      status: (days !== null && days <= 5 ? "final" : "boarding") as "final" | "boarding",
    };
  });

  return (
    <div>
      <div className="mb-6">
        <h2 className="font-display text-2xl text-ink font-semibold">Good to see you, {firstName} ✈</h2>
        <p className="text-ink/65 text-sm mt-1">{upcomingDeadlines.length} tracked application{upcomingDeadlines.length !== 1 ? "s" : ""} closing soon.</p>
      </div>

      <div className="bg-ink text-white rounded-2xl px-5 sm:px-6 py-5 mb-7 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
        <div className="shrink-0">
          <div className="font-mono text-[11px] uppercase tracking-wide text-white/50">Boarding progress</div>
          <div className="text-[15px] mt-0.5">Complete your profile for better matches</div>
        </div>
        <div className="flex items-center gap-3 sm:contents">
          <AnimatedProgressBar percent={profileCompletion} className="flex-1 h-2 rounded-full bg-white/15 overflow-hidden" />
          <div className="font-mono font-semibold text-gold shrink-0">{profileCompletion}%</div>
        </div>
      </div>

      <Stagger className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-7">
        <StaggerItem><StatCard label="Applications" value={String(totalApplications)} delta={totalApplications > 0 ? "Tracked" : "None yet"} deltaTone="neutral" /></StaggerItem>
        <StaggerItem><StatCard label="Saved" value={String(savedCount)} delta="opportunities" deltaTone="neutral" /></StaggerItem>
        <StaggerItem><StatCard label="Upcoming deadlines" value={String(upcomingDeadlines.length)} delta={upcomingDeadlines.length > 0 ? "act soon" : "all clear"} deltaTone={upcomingDeadlines.length > 0 ? "warn" : "good"} /></StaggerItem>
        <StaggerItem><StatCard label="Profile" value={`${profileCompletion}%`} delta="complete" deltaTone="neutral" /></StaggerItem>
      </Stagger>

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5">
        <div>
          <div className="mb-5">
            <DeparturesBoard title={skillMatchIds.length > 0 ? "Matched to your skills" : "Recommended for you"} clock="LIVE" rows={recommendedRows} />
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-ink">Application pipeline</h3>
              <Link href="/app/applications" className="font-mono text-xs text-teal font-semibold">View all →</Link>
            </div>
            {applications.length === 0 ? (
              <p className="text-sm text-ink/50 py-4">No applications tracked yet.</p>
            ) : (
              <Stagger>
                {applications.map((a) => (
                  <StaggerItem key={a.id} className="flex justify-between items-center py-3 border-b border-line last:border-none">
                    <div>
                      <div className="text-sm font-medium text-ink">{a.opportunity.title}</div>
                      <div className="text-xs text-ink/50">{a.opportunity.organization}</div>
                    </div>
                    <span className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-md ${tagTone[a.status]}`}>{a.status}</span>
                  </StaggerItem>
                ))}
              </Stagger>
            )}
          </div>
        </div>

        <div>
          <div className="bg-white border border-line rounded-2xl p-5 mb-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-ink">Upcoming deadlines</h3>
            </div>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-sm text-ink/50 py-4">Nothing due soon.</p>
            ) : (
              <Stagger>
                {upcomingDeadlines.map((d) => {
                  const days = daysUntil(d.opportunity.deadline);
                  return (
                    <StaggerItem key={d.id} className="flex justify-between items-center py-3 border-b border-line last:border-none">
                      <div>
                        <div className="text-sm font-medium text-ink">{d.opportunity.title}</div>
                        <div className="text-xs text-ink/50">{d.opportunity.organization}</div>
                      </div>
                      <span className={`font-mono text-xs font-semibold ${days !== null && days <= 5 ? "text-coral" : "text-ink/50"}`}>
                        {days === null ? "No deadline" : `${days} days`}
                      </span>
                    </StaggerItem>
                  );
                })}
              </Stagger>
            )}
          </div>

          <div className="bg-muted rounded-2xl p-4">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Ask your co-pilot</div>
            <MotionTap className="block mt-3">
              <Link href="/app/coach" className="flex gap-2 items-center bg-white border-[1.5px] border-line rounded-xl px-3 py-2.5">
                <span className="flex-1 text-[13.5px] text-ink/50">Ask anything about your career...</span>
                <MessageCircle size={16} className="text-ink" />
              </Link>
            </MotionTap>
          </div>
        </div>
      </div>
    </div>
  );
}
