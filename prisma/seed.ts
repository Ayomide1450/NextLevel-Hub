import { PrismaClient, OpportunityCategory } from "@prisma/client";

const prisma = new PrismaClient();

// Deadlines are computed relative to "now" so the seed data stays realistic
// no matter when you actually run it, instead of hardcoding calendar dates.
const daysFromNow = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

const opportunities = [
  {
    title: "Chevening Scholarship",
    organization: "UK Government / FCDO",
    description:
      "Chevening is the UK government's international scholarships programme, funding a one-year master's degree at any UK university for outstanding emerging leaders from around the world. Scholars join a global network of over 50,000 Chevening alumni across 160+ countries.",
    category: OpportunityCategory.SCHOLARSHIP,
    country: "United Kingdom",
    remote: false,
    funding: "Fully Funded",
    deadline: daysFromNow(12),
    applyUrl: "https://www.chevening.org/apply/",
    featured: true,
  },
  {
    title: "Google UX Design Internship",
    organization: "Google",
    description:
      "A paid internship for aspiring UX designers to work on real Google products, mentored by senior designers, with a fully remote-friendly setup.",
    category: OpportunityCategory.INTERNSHIP,
    country: "Remote",
    remote: true,
    funding: "Paid",
    deadline: daysFromNow(4),
    applyUrl: "https://careers.google.com/",
    featured: true,
  },
  {
    title: "Mastercard Foundation Fellowship",
    organization: "Mastercard Foundation",
    description:
      "A fully funded fellowship supporting young African leaders driving community and economic transformation across the continent.",
    category: OpportunityCategory.FELLOWSHIP,
    country: "Pan-Africa",
    remote: false,
    funding: "Fully Funded",
    deadline: daysFromNow(33),
    applyUrl: "https://mastercardfdn.org/",
    featured: false,
  },
  {
    title: "MTN Graduate Programme",
    organization: "MTN Nigeria",
    description:
      "A 12-month structured graduate programme rotating across MTN's core business units, designed for recent graduates ready to build a career in telecoms.",
    category: OpportunityCategory.REMOTE_JOB,
    country: "Nigeria",
    remote: false,
    funding: "Paid",
    deadline: daysFromNow(21),
    applyUrl: "https://www.mtn.ng/careers/",
    featured: false,
  },
  {
    title: "DAAD Scholarship",
    organization: "German Academic Exchange Service",
    description:
      "Fully funded master's and PhD scholarships for international students to study at German universities, covering tuition, living costs, and travel.",
    category: OpportunityCategory.SCHOLARSHIP,
    country: "Germany",
    remote: false,
    funding: "Fully Funded",
    deadline: daysFromNow(42),
    applyUrl: "https://www.daad.de/en/",
    featured: false,
  },
  {
    title: "Fulbright Foreign Student Program",
    organization: "U.S. Department of State",
    description:
      "Fully funded graduate study and research opportunities in the United States for outstanding international students.",
    category: OpportunityCategory.SCHOLARSHIP,
    country: "United States",
    remote: false,
    funding: "Fully Funded",
    deadline: daysFromNow(61),
    applyUrl: "https://foreign.fulbrightonline.org/",
    featured: false,
  },
  {
    title: "Figma Design Circle Competition",
    organization: "Figma",
    description:
      "A global design competition open to product designers of all levels — submit a case study for a chance at mentorship and a cash prize.",
    category: OpportunityCategory.COMPETITION,
    country: "Remote",
    remote: true,
    funding: "Prize: $5,000",
    deadline: daysFromNow(6),
    applyUrl: "https://www.figma.com/",
    featured: false,
  },
  {
    title: "Commonwealth Scholarship",
    organization: "UK Commonwealth Scholarship Commission",
    description:
      "Fully funded master's and PhD scholarships for students from Commonwealth countries to study in the UK, with a focus on development impact.",
    category: OpportunityCategory.SCHOLARSHIP,
    country: "United Kingdom",
    remote: false,
    funding: "Fully Funded",
    deadline: daysFromNow(28),
    applyUrl: "https://cscuk.fcdo.gov.uk/",
    featured: false,
  },
];

async function main() {
  console.log("Seeding opportunities...");
  for (const opp of opportunities) {
    const existing = await prisma.opportunity.findFirst({ where: { title: opp.title, organization: opp.organization } });
    if (existing) {
      await prisma.opportunity.update({ where: { id: existing.id }, data: opp });
    } else {
      await prisma.opportunity.create({ data: opp });
    }
  }
  console.log(`Seeded ${opportunities.length} opportunities.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
