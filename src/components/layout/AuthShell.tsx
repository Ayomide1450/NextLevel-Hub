import Link from "next/link";
import { Plane } from "lucide-react";
import DeparturesBoard from "@/components/ui/DeparturesBoard";
import FadeInSection from "@/components/ui/FadeInSection";
import { prisma } from "@/lib/prisma";

const CATEGORY_DISPLAY: Record<string, string> = {
  SCHOLARSHIP: "Scholarship", REMOTE_JOB: "Remote Job", JOB: "Job", INTERNSHIP: "Internship",
  GRANT: "Grant", FELLOWSHIP: "Fellowship", COMPETITION: "Competition", CONFERENCE: "Conference",
  FREE_TRAINING: "Training", PAID_TRAINING: "Training", UNITED_NATIONS: "UN Programme", LEADERSHIP_PROGRAM: "Leadership",
};

function boardStatus(deadline: Date | null): "boarding" | "open" | "final" {
  if (!deadline) return "open";
  const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysLeft <= 7) return "final";
  if (daysLeft <= 30) return "boarding";
  return "open";
}

function closesLabel(deadline: Date | null): string {
  if (!deadline) return "Open";
  const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  return daysLeft <= 0 ? "Today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
}

export default async function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const realOpportunities = await prisma.opportunity.findMany({
    where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
  const rows = realOpportunities.map((o) => ({
    dest: o.title,
    org: `${o.organization} · ${o.country || (o.remote ? "Remote" : "")}`,
    type: CATEGORY_DISPLAY[o.category] ?? o.category,
    closes: closesLabel(o.deadline),
    status: boardStatus(o.deadline),
  }));
  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative flex flex-col justify-center px-5 sm:px-10 md:px-20 py-10 sm:py-14 overflow-hidden">
        {/* Faint ambient glow behind the form — echoes the homepage hero, keeps the whole site feeling of one piece */}
        <div
          aria-hidden="true"
          className="animate-gradient-drift pointer-events-none absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full opacity-[0.08] blur-3xl"
          style={{ background: "linear-gradient(120deg, #F0A202, #12203B, #2AA1A1)" }}
        />
        <FadeInSection className="relative">
          <Link href="/" className="flex items-center gap-2.5 font-display font-bold text-lg text-ink mb-12">
            <span className="w-[30px] h-[30px] rounded-lg bg-ink flex items-center justify-center">
              <Plane size={16} className="text-white" />
            </span>
            NextLevel Hub
          </Link>
          <div className="max-w-[440px] w-full">
            <h1 className="font-display text-[30px] lg:text-[34px] text-ink font-semibold mb-2">{title}</h1>
            <p className="text-ink/60 text-sm lg:text-base mb-8">{subtitle}</p>
            {children}
          </div>
        </FadeInSection>
      </div>
      <div className="hidden lg:flex relative items-center justify-center px-14 overflow-hidden" style={{ background: "linear-gradient(160deg, #12203B 0%, #1a2d52 100%)" }}>
        {/* Decorative dashed accents floating in the dark panel — subtle, GPU-accelerated only */}
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute top-20 right-16">
          <div className="w-12 h-12 rounded-2xl border-[1.5px] border-dashed border-white/15" />
        </div>
        <div aria-hidden="true" className="animate-float-slow-delayed pointer-events-none absolute bottom-24 left-10">
          <div className="w-8 h-8 rounded-full border-[1.5px] border-dashed border-gold/25" />
        </div>
        <FadeInSection delayMs={150} className="max-w-[520px] w-full relative">
          <DeparturesBoard rows={rows} />
        </FadeInSection>
      </div>
    </div>
  );
}
