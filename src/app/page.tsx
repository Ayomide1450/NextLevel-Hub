import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { buildOrganizationJsonLd } from "@/lib/structured-data";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import NewsletterForm from "@/components/ui/NewsletterForm";
import FadeInSection from "@/components/ui/FadeInSection";
import TestimonialCarousel from "@/components/ui/TestimonialCarousel";
import DeparturesBoard from "@/components/ui/DeparturesBoard";
import { Stagger, StaggerItem } from "@/components/ui/Stagger";
import MotionTap from "@/components/ui/MotionTap";
import FlightPathLabel from "@/components/ui/FlightPathLabel";
import ParallaxHeroBoard from "@/components/ui/ParallaxHeroBoard";
import { getOrSetCache, CACHE_KEYS, CACHE_TTL } from "@/lib/cache";
import { computeHomepageStats, roundedCount } from "@/lib/homepage-stats";
import {
  GraduationCap,
  Laptop,
  FileText,
  FilePlus,
  Landmark,
  Award,
  Trophy,
  BookOpen,
  Mail,
  MessageCircle,
  Mic,
} from "lucide-react";

// Explicit canonical — layout.tsx's metadataBase alone doesn't emit a
// <link rel="canonical"> tag, and every page needs its own (this one isn't
// inherited safely by child routes, which each need their own distinct
// canonical rather than all pointing back at the homepage).
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const CATEGORY_DISPLAY: Record<string, string> = {
  SCHOLARSHIP: "Scholarship", REMOTE_JOB: "Remote Job", JOB: "Job", INTERNSHIP: "Internship",
  GRANT: "Grant", FELLOWSHIP: "Fellowship", COMPETITION: "Competition", CONFERENCE: "Conference",
  FREE_TRAINING: "Training", PAID_TRAINING: "Training", UNITED_NATIONS: "UN Programme", LEADERSHIP_PROGRAM: "Leadership",
};

import { boardStatus, closesLabel } from "@/lib/deadline-status";

const gates = [
  { num: "GATE 01", title: "Discover", desc: "Matched against your skills, field and location — not a keyword search you run yourself." },
  { num: "GATE 02", title: "Prepare", desc: "Your CV gets an ATS score, section-by-section feedback, and a drafted cover letter." },
  { num: "GATE 03", title: "Apply", desc: "You apply directly on the source site; we track the deadline so it never slips past you." },
  { num: "GATE 04", title: "Arrive", desc: "Interview, offer, acceptance — one status line per application, not five open tabs." },
];

// `categories` is one entry per card; each lists every raw enum value that
// counts toward it, so Training (which is FREE_TRAINING/PAID_TRAINING as two
// separate categories in the data model — see OpportunityCategory in
// schema.prisma) can show a single combined "open" count instead of needing
// two separate cards or undercounting by only checking one of them.
const categories = [
  { icon: GraduationCap, name: "Scholarships", categories: ["SCHOLARSHIP"] },
  { icon: Laptop, name: "Remote Jobs", categories: ["REMOTE_JOB"] },
  { icon: FileText, name: "Internships", categories: ["INTERNSHIP"] },
  { icon: BookOpen, name: "Training", categories: ["FREE_TRAINING", "PAID_TRAINING"] },
  { icon: Landmark, name: "Grants", categories: ["GRANT"] },
  { icon: Award, name: "Fellowships", categories: ["FELLOWSHIP"] },
  { icon: Trophy, name: "Competitions", categories: ["COMPETITION"] },
];

const aiFeatures = [
  { icon: FileText, title: "Resume X-ray", desc: "Upload your CV, get an ATS score out of 100, and rewritten bullet points — in under 15 seconds." },
  { icon: FilePlus, title: "Resume Builder", desc: "No CV yet? Build one from a blank page with AI guidance, no design decisions required." },
  { icon: Mail, title: "Cover letters, drafted", desc: "Paste a job description and get a tailored, editable cover letter — ready to export as PDF or DOCX." },
  { icon: Mic, title: "AI mock interview", desc: "A real voice conversation with an AI interviewer for your role, then a scored report — practice before it counts." },
  { icon: MessageCircle, title: "Ask your co-pilot", desc: "\"Which scholarship fits me?\" \"How do I prepare for this interview?\" — answered against your actual profile, not generic advice." },
];

const postcards = [
  { quote: "I found the Chevening deadline three weeks before it closed, and the AI cover letter draft saved me a whole weekend.", who: "Amaka", role: "Lagos → Chevening Scholar", rating: 5 },
  { quote: "My CV score went from 58 to 91. I started hearing back from remote roles within two weeks.", who: "Tunde", role: "Ibadan → Remote Product Design", rating: 5 },
  { quote: "The deadline reminders alone are worth it. I used to lose track across a dozen browser tabs.", who: "Grace", role: "Abuja → Mastercard Fellow", rating: 5 },
  { quote: "The AI Coach felt like having a career mentor on call at 2am — genuinely useful, not generic advice.", who: "Chidi", role: "Enugu → UX Research Intern", rating: 5 },
  { quote: "I've tried three other job boards. This is the first one that actually matched things I'd apply to.", who: "Bisi", role: "Port Harcourt → Data Analyst", rating: 4 },
];

export default async function LandingPage() {
  const [realOpportunitiesRaw, homepageStats] = await Promise.all([
    getOrSetCache(
      CACHE_KEYS.FEATURED_OPPORTUNITIES,
      CACHE_TTL.FEATURED_OPPORTUNITIES,
      () =>
        prisma.opportunity.findMany({
          where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
          orderBy: { createdAt: "desc" },
          take: 4,
        })
    ),
    getOrSetCache(CACHE_KEYS.HOMEPAGE_STATS, CACHE_TTL.HOMEPAGE_STATS, computeHomepageStats),
  ]);
  // JSON (what the cache stores) has no Date type — a cache hit hands back
  // deadline as a string, which would crash the .getTime() calls below.
  const realOpportunities = realOpportunitiesRaw.map((o) => ({ ...o, deadline: o.deadline ? new Date(o.deadline) : null }));
  const heroRows = realOpportunities.map((o) => ({
    id: o.id,
    dest: o.title,
    org: `${o.organization} · ${o.destinationCountry || (o.remote ? "Remote" : "")}`,
    type: CATEGORY_DISPLAY[o.category] ?? o.category,
    closes: closesLabel(o.deadline),
    status: boardStatus(o.deadline),
  }));
  const stats = [
    { value: roundedCount(homepageStats.totalOpportunities), label: "OPPORTUNITIES TRACKED" },
    { value: String(homepageStats.countriesCovered), label: "COUNTRIES COVERED" },
    { value: "<15s", label: "AI RESUME REVIEW" },
    { value: roundedCount(homepageStats.applicationsTracked), label: "APPLICATIONS TRACKED" },
  ];
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <div>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildOrganizationJsonLd()) }}
      />
      <Navbar />
      <main>

      {/* ---------------- HERO ---------------- */}
      <section className="relative pt-6 sm:pt-14 pb-8 sm:pb-24 max-w-[1320px] mx-auto px-4 sm:px-8 overflow-hidden">
        {/* Ambient animated glow — pure decoration, sits behind everything, never interactive */}
        <div
          aria-hidden="true"
          className="animate-gradient-drift brand-gradient-blob pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[600px] rounded-full opacity-[0.15] blur-3xl"
        />
        {/* Floating decorative accents — subtle, GPU-accelerated transforms only */}
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute top-24 right-[8%] hidden lg:block">
          <div className="w-14 h-14 rounded-2xl border-[1.5px] border-dashed border-gold/40 bg-white/40 backdrop-blur-sm" />
        </div>
        <div aria-hidden="true" className="animate-float-slow-delayed pointer-events-none absolute bottom-10 left-[4%] hidden lg:block">
          <div className="w-10 h-10 rounded-full border-[1.5px] border-dashed border-teal/40 bg-white/40 backdrop-blur-sm" />
        </div>

        <div className="relative grid md:grid-cols-2 gap-8 sm:gap-14 items-center">
          <div>
            <FadeInSection>
              <FlightPathLabel />
            </FadeInSection>
            <FadeInSection delayMs={80}>
              <h1 className="font-display text-[32px] sm:text-[42px] md:text-[56px] lg:text-[64px] leading-[1.1] sm:leading-[1.03] mt-5 mb-5 max-w-[600px] text-ink font-semibold">
                Board your next opportunity.
              </h1>
            </FadeInSection>
            <FadeInSection delayMs={160}>
              <p className="text-[16px] sm:text-[17px] lg:text-[18.5px] text-ink/75 max-w-[500px] mb-8 font-medium">
                NextLevel Hub finds the scholarships, jobs, grants and fellowships that actually match you — then helps you prepare a winning application.
              </p>
            </FadeInSection>
            <FadeInSection delayMs={240}>
              <div className="flex flex-col sm:flex-row gap-3 sm:gap-3.5 mb-8">
                <MotionTap>
                  <Link href="/signup" className="group inline-flex items-center justify-center gap-2 font-semibold text-sm px-[22px] py-3 rounded-xl bg-gold text-ink hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-8px_rgba(240,162,2,0.55)] transition-all duration-300">
                    Get matched — it&apos;s free
                  </Link>
                </MotionTap>
                <MotionTap>
                  <Link href="/opportunities" className="inline-flex items-center justify-center gap-2 font-semibold text-sm px-[22px] py-3 rounded-xl border-[1.5px] border-line-2 text-ink hover:border-ink hover:-translate-y-0.5 transition-all duration-300">
                    Browse opportunities →
                  </Link>
                </MotionTap>
              </div>
            </FadeInSection>
            <FadeInSection delayMs={320}>
              <div className="font-mono text-xs text-ink/75 font-medium">No credit card · 3-minute setup · {roundedCount(homepageStats.totalOpportunities)} opportunities tracked</div>
            </FadeInSection>
          </div>

          <FadeInSection delayMs={200}>
            <ParallaxHeroBoard>
              <DeparturesBoard rows={heroRows} variant="hero" />
            </ParallaxHeroBoard>
          </FadeInSection>
        </div>
      </section>

      {/* ---------------- STAT STRIP ---------------- */}
      <div className="border-t border-b border-line py-7">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 flex flex-wrap justify-between gap-5">
          {stats.map((s) => (
            <div key={s.label} className="font-mono">
              <b className="block font-display text-[26px] text-ink font-semibold">{s.value}</b>
              <span className="text-[11.5px] font-medium text-ink/75 tracking-wide">{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ---------------- HOW IT WORKS ---------------- */}
      <section className="py-12 sm:py-24 max-w-[1320px] mx-auto px-4 sm:px-8">
        <FadeInSection className="max-w-[640px] mb-12">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">How it works</div>
          <h2 className="font-display text-[36px] mt-3 text-ink font-semibold">Four gates to your next level.</h2>
          <p className="text-ink/65 mt-3 text-[15.5px]">Most sites stop at listing opportunities. We stay with you from discovery through arrival.</p>
        </FadeInSection>
        <Stagger className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 border-t-[1.5px] border-b-[1.5px] border-ink">
          {gates.map((g, i) => (
            <StaggerItem key={g.title} className={`p-6 ${i < gates.length - 1 ? "md:border-r-[1.5px] border-ink" : ""}`}>
              <div className="font-mono text-xs text-gold-deep font-semibold">{g.num}</div>
              <h3 className="font-display text-lg mt-2.5 mb-2 text-ink font-semibold">{g.title}</h3>
              <p className="text-[13.5px] font-medium text-ink/75">{g.desc}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* ---------------- CATEGORIES ---------------- */}
      <section className="pb-12 sm:pb-24 max-w-[1320px] mx-auto px-4 sm:px-8">
        <FadeInSection className="max-w-[640px] mb-12">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep">Where you can go</div>
          <h2 className="font-display text-[36px] mt-3 text-ink font-semibold">Every kind of opportunity, one terminal.</h2>
        </FadeInSection>
        <Stagger className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {categories.map((c) => (
            <StaggerItem key={c.name} className="bg-white border border-line rounded-2xl p-5 flex items-center gap-3.5 hover:border-ink hover:-translate-y-0.5 transition">
              <span className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center flex-shrink-0">
                <c.icon size={20} className="text-ink" />
              </span>
              <div>
                <h3 className="text-[15.5px] font-semibold text-ink">{c.name}</h3>
                <span className="font-mono text-xs font-medium text-ink/75">
                  {roundedCount(c.categories.reduce((sum, cat) => sum + (homepageStats.categoryCounts[cat] ?? 0), 0))} open
                </span>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* ---------------- AI CO-PILOT ---------------- */}
      <section className="pb-12 sm:pb-24 px-4 sm:px-8">
        <div className="max-w-[1320px] mx-auto bg-ink rounded-3xl px-6 py-8 sm:px-14 sm:py-16">
          <div className="max-w-[640px] mb-10 sm:mb-12">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold">Your co-pilot</div>
            <h2 className="font-display text-[26px] sm:text-[36px] lg:text-[40px] mt-3 text-white font-semibold">AI that works the application with you.</h2>
            <p className="text-white/60 mt-3 text-[14px] sm:text-[15.5px]">Not a chatbot bolted onto a job board — tools built around actually winning the opportunity.</p>
          </div>
          {/* 5 cards now (AI mock interview added) — lg:grid-cols-5 keeps them
              on one row on desktop instead of wrapping and growing the panel
              taller; sm:grid-cols-2/md:grid-cols-3 are unchanged 2-row wraps
              on smaller screens, same footprint class this section already had. */}
          <Stagger className="grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {aiFeatures.map((f) => (
              <StaggerItem key={f.title} className="bg-white/5 border border-white/10 rounded-2xl p-5 sm:p-6">
                <span className="w-9 h-9 rounded-lg bg-gold flex items-center justify-center mb-4">
                  <f.icon size={18} className="text-ink" />
                </span>
                <h3 className="text-white text-base font-semibold mb-2">{f.title}</h3>
                <p className="text-white/70 text-[13.5px] font-medium">{f.desc}</p>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ---------------- COMING SOON: LEARNING HUB ---------------- */}
      <section className="px-4 sm:px-8 pb-12 sm:pb-24">
        <div className="max-w-[1320px] mx-auto border-[1.5px] border-dashed border-line-2 rounded-3xl px-6 py-10 sm:px-14 sm:py-12 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep bg-gold/10 px-2.5 py-1 rounded-full">Coming soon</span>
            <h2 className="font-display text-2xl text-ink font-semibold mt-3 mb-2">Learning Hub</h2>
            <p className="text-ink/75 text-sm font-medium max-w-[480px]">
              Free courses and skill paths, matched to the gaps your resume analysis actually finds — not a generic course catalog.
            </p>
          </div>
          <span className="font-mono text-xs text-ink/75 font-medium shrink-0">In development</span>
        </div>
      </section>

      {/* ---------------- TESTIMONIALS ---------------- */}
      <section className="pb-12 sm:pb-24">
        <FadeInSection className="max-w-[640px] mb-10 mx-auto px-4 sm:px-8" delayMs={0}>
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-gold-deep text-center sm:text-left">Postcards from the terminal</div>
          <h2 className="font-display text-[28px] sm:text-[36px] mt-3 text-ink font-semibold text-center sm:text-left">People who boarded early.</h2>
        </FadeInSection>
        <FadeInSection delayMs={100}>
          <TestimonialCarousel testimonials={postcards} />
        </FadeInSection>
      </section>


      {/* ---------------- FINAL CTA ---------------- */}
      <section className="pb-12 sm:pb-24 px-4 sm:px-8">
        <div className="max-w-[1320px] mx-auto bg-muted rounded-3xl px-6 py-10 sm:px-14 sm:py-14 flex flex-col md:flex-row items-center justify-between gap-8 sm:gap-10">
          <h2 className="font-display text-[24px] sm:text-[30px] lg:text-[34px] max-w-[440px] text-ink font-semibold text-center md:text-left">
            Your seat is ready. Let&apos;s find where you&apos;re headed next.
          </h2>
          <NewsletterForm />
        </div>
      </section>

      </main>
      <Footer />
    </div>
  );
}
