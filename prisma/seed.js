const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const opportunities = [
  {
    id: "chevening-scholarship",
    title: "Chevening Scholarship",
    organization: "UK Government / FCDO",
    description: "Chevening is the UK government's international scholarships programme, funding a one-year master's degree at any UK university for outstanding emerging leaders from around the world.",
    category: "SCHOLARSHIP",
    country: "United Kingdom",
    remote: false,
    funding: "Fully Funded",
    deadline: new Date("2026-11-03"),
    applyUrl: "https://www.chevening.org/apply/",
    featured: true,
  },
  {
    id: "google-ux-internship",
    title: "Google UX Design Internship",
    organization: "Google",
    description: "A paid internship for aspiring UX designers to work alongside Google's product design teams on real-world projects.",
    category: "INTERNSHIP",
    country: null,
    remote: true,
    funding: "Paid",
    deadline: new Date("2026-07-14"),
    applyUrl: "https://careers.google.com/",
    featured: true,
  },
  {
    id: "mastercard-fellowship",
    title: "Mastercard Foundation Fellowship",
    organization: "Mastercard Foundation",
    description: "A fellowship supporting emerging African leaders committed to community impact, with funding, mentorship, and a global alumni network.",
    category: "FELLOWSHIP",
    country: "Pan-Africa",
    remote: false,
    funding: "Fully Funded",
    deadline: new Date("2026-08-10"),
    applyUrl: "https://mastercardfdn.org/",
    featured: false,
  },
  {
    id: "mtn-graduate-programme",
    title: "MTN Graduate Programme",
    organization: "MTN Nigeria",
    description: "An 18-month rotational graduate programme across MTN Nigeria's core business units, designed for early-career professionals.",
    category: "REMOTE_JOB",
    country: "Nigeria",
    remote: false,
    funding: "Paid",
    deadline: new Date("2026-07-31"),
    applyUrl: "https://www.mtnonline.com/careers",
    featured: false,
  },
  {
    id: "daad-scholarship",
    title: "DAAD Scholarship",
    organization: "German Academic Exchange Service",
    description: "Fully-funded master's and PhD scholarships for international students to study at German universities.",
    category: "SCHOLARSHIP",
    country: "Germany",
    remote: false,
    funding: "Fully Funded",
    deadline: new Date("2026-08-22"),
    applyUrl: "https://www.daad.de/en/",
    featured: false,
  },
  {
    id: "fulbright-program",
    title: "Fulbright Program",
    organization: "U.S. Department of State",
    description: "Fully-funded graduate study, research, and teaching opportunities in the United States for international students.",
    category: "SCHOLARSHIP",
    country: "United States",
    remote: false,
    funding: "Fully Funded",
    deadline: new Date("2026-09-12"),
    applyUrl: "https://foreign.fulbrightonline.org/",
    featured: false,
  },
  {
    id: "figma-design-circle",
    title: "Figma Design Circle",
    organization: "Figma",
    description: "A global design competition for early-career designers to showcase original work and win mentorship with Figma's product design team.",
    category: "COMPETITION",
    country: null,
    remote: true,
    funding: "Paid",
    deadline: new Date("2026-07-17"),
    applyUrl: "https://www.figma.com/",
    featured: false,
  },
  {
    id: "commonwealth-scholarship",
    title: "Commonwealth Scholarship",
    organization: "UK Government",
    description: "Scholarships for citizens of Commonwealth countries to pursue master's or PhD study in the UK, with a focus on development impact.",
    category: "SCHOLARSHIP",
    country: "United Kingdom",
    remote: false,
    funding: "Fully Funded",
    deadline: new Date("2026-08-09"),
    applyUrl: "https://cscuk.fcdo.gov.uk/",
    featured: false,
  },
];

async function main() {
  for (const o of opportunities) {
    await prisma.opportunity.upsert({
      where: { id: o.id },
      update: o,
      create: o,
    });
  }
  console.log(`Seeded ${opportunities.length} opportunities.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
