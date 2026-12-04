// Read-only diagnostic: why does a candidate see a particular company name?
//
// Written for a reported bug where a candidate's final-interview email was
// branded with a different organisation than the recruiter's own. The branding
// chain has four links and guessing which one is wrong wastes more time than
// printing all four.
//
// PERFORMS NO WRITES. Every call below is a findMany/findFirst.
//
//   node scripts/diagnose-invite-company.mjs ayomidegabriel15@gmail.com
//
// Prints nothing secret — names, emails and ids for the one candidate you ask
// about.

import fs from "node:fs";
import { PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
const wantProd = args.includes("--prod");
const needle = args.find((a) => !a.startsWith("--"));

if (!needle) {
  console.error("Usage: node scripts/diagnose-invite-company.mjs <candidate-email> [--prod]");
  process.exit(1);
}

// Dev and prod are SEPARATE databases here, and the default `.env` points at
// dev — which lags prod's schema, so a dev run fails on a missing column and
// tells you nothing about the data you asked about. Make the choice explicit
// and print it, because silently reading the wrong database is worse than an
// error: it answers confidently about rows that aren't the ones in question.
if (wantProd) {
  const file = ".env.production.local";
  if (!fs.existsSync(file)) {
    console.error(`--prod needs ${file}, which isn't here.`);
    process.exit(1);
  }
  // Parsed line by line rather than with one clever regex: these files are
  // written by `vercel env pull` and by hand, so they carry `export ` prefixes,
  // single or double quotes, CRLF endings, comments and blank lines. A regex
  // that half-handles that yields a string which looks like a URL and isn't,
  // and Prisma then reports a protocol error that reads like a database fault.
  const env = {};
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).replace(/^export\s+/, "").trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }

  // DIRECT_URL first: a one-off script wants the direct connection, not the
  // pooler, which is sized for the serverless app. POSTGRES_* are the names
  // the Supabase/Vercel integration writes.
  //
  // Deliberately NOT validating the protocol. An earlier version required
  // /^postgres(ql)?:\/\// and rejected the real connection string, which sent
  // this diagnostic down two dead ends. Whatever string the production build
  // connects with is by definition the right one — Prisma is the authority on
  // whether it can use it, not a regex here.
  const candidates = ["DIRECT_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_URL"];
  const chosenKey = candidates.find((k) => (env[k] ?? "").length > 0);

  if (!chosenKey) {
    console.error(`\nCouldn't find a usable Postgres URL in ${file}.`);
    console.error("Keys present in that file (values not shown):");
    for (const k of Object.keys(env).sort()) {
      const v = env[k] ?? "";
      const shape = /^postgres(ql)?:\/\//.test(v)
        ? "looks like a postgres URL"
        : `starts with "${v.slice(0, 10)}..."`;
      console.error(`  ${k}  — ${shape}`);
    }
    console.error("\nTell me which key holds the production connection string.");
    process.exit(1);
  }

  process.env.DATABASE_URL = env[chosenKey];
  const url = env[chosenKey];
  console.log(`(using ${chosenKey} from ${file})`);
  if (!/^postgres(ql)?:\/\//.test(url)) {
    console.log(
      `(note: ${chosenKey} does not start with postgres:// — trying it anyway, Prisma will say if it can't use it)`
    );
  }
  // Host only, never the password — this output may get pasted into a chat.
  const host = url.replace(/^.*@/, "").replace(/\/.*$/, "");
  console.log(`\n*** READING PRODUCTION *** (${host})`);
} else {
  console.log("\n*** READING THE DEFAULT (DEV) DATABASE *** — pass --prod for production");
}

const prisma = new PrismaClient();

function line() {
  console.log("-".repeat(72));
}

const invites = await prisma.interviewInvite.findMany({
  where: { candidateEmail: { equals: needle, mode: "insensitive" } },
  orderBy: { createdAt: "desc" },
  select: {
    id: true,
    companyName: true,
    roleTitle: true,
    recruiterId: true,
    applicationId: true,
    opportunityId: true,
    stage: true,
    deletedAt: true,
    createdAt: true,
  },
});

if (invites.length === 0) {
  console.log(`No invite found for ${needle}.`);
  await prisma.$disconnect();
  process.exit(0);
}

console.log(`\n${invites.length} invite row(s) for ${needle}\n`);

for (const invite of invites) {
  line();
  console.log(`invite        ${invite.id}`);
  console.log(`role          ${invite.roleTitle}`);
  console.log(`stage         ${invite.stage}${invite.deletedAt ? "  (DELETED)" : ""}`);
  console.log(`created       ${invite.createdAt.toISOString()}`);
  console.log("");
  console.log(`>> companyName STORED ON THE INVITE:  "${invite.companyName}"`);
  console.log("   ^ this is what the candidate's pages show, and what email");
  console.log("     falls back to when no verified company resolves.");
  console.log("");
  console.log(`applicationId ${invite.applicationId ?? "(none — created directly, not from an application)"}`);

  // Link 2: the account that owns this invite. Everything downstream is
  // resolved from THIS id, not from whoever is logged in.
  const recruiter = await prisma.user.findUnique({
    where: { id: invite.recruiterId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      profile: { select: { company: true, companyVerified: true, companyReplyToEmail: true } },
    },
  });

  console.log("");
  console.log(`invite.recruiterId   ${invite.recruiterId}`);
  if (!recruiter) {
    console.log("   !! no User row with that id");
  } else {
    console.log(`  account            ${recruiter.name ?? "(no name)"} <${recruiter.email}>  role=${recruiter.role}`);
    console.log(`  profile.company    "${recruiter.profile?.company ?? ""}"`);
    console.log(`  companyVerified    ${recruiter.profile?.companyVerified === true}`);
    console.log(`  companyReplyToEmail ${recruiter.profile?.companyReplyToEmail ?? "(not set)"}`);
    console.log("");
    if (recruiter.profile?.companyVerified) {
      console.log(`  >> EMAIL WILL BE BRANDED: "${recruiter.profile.company?.trim()}"`);
    } else {
      console.log(`  >> NOT VERIFIED, so email falls back to the stored name: "${invite.companyName}"`);
      console.log("     ^ if this is the wrong name, THIS is the cause: the owning");
      console.log("       account has no verified company to brand with.");
    }
  }

  // Link 3: teams. resolveCompanySender reads the WORKSPACE OWNER, so a
  // membership in another company's workspace redirects the branding there.
  const [owns, memberOf] = await Promise.all([
    prisma.recruiterTeamMember.findMany({
      where: { ownerRecruiterId: invite.recruiterId },
      select: { memberUserId: true },
    }),
    prisma.recruiterTeamMember.findMany({
      where: { memberUserId: invite.recruiterId },
      orderBy: { createdAt: "asc" },
      select: { ownerRecruiterId: true, createdAt: true },
    }),
  ]);

  console.log("");
  console.log(`  owns a workspace   ${owns.length > 0 ? `yes (${owns.length} member(s))` : "no"}`);
  console.log(`  member of          ${memberOf.length} other workspace(s)`);
  for (const m of memberOf) {
    const owner = await prisma.user.findUnique({
      where: { id: m.ownerRecruiterId },
      select: { email: true, profile: { select: { company: true, companyVerified: true } } },
    });
    console.log(
      `    - ${owner?.profile?.company ?? "(no company)"} <${owner?.email ?? "?"}>` +
        `  verified=${owner?.profile?.companyVerified === true}  joined=${m.createdAt.toISOString()}`
    );
  }
  if (owns.length === 0 && memberOf.length > 0) {
    console.log("");
    console.log("    !! This account owns no workspace but belongs to one, so");
    console.log("       resolveCompanySender brands its email with the OWNER's");
    console.log("       company above — by design, but wrong if these are");
    console.log("       unrelated companies.");
  }

  // Link 4: the posting, the original source of the bad string.
  if (invite.opportunityId) {
    const opp = await prisma.opportunity.findUnique({
      where: { id: invite.opportunityId },
      select: { title: true, organization: true, submittedBy: true },
    });
    console.log("");
    console.log(`  posting            "${opp?.title ?? "?"}"`);
    console.log(`  posting.organization "${opp?.organization ?? ""}"   <- the original free text`);
    console.log(`  posting.submittedBy ${opp?.submittedBy ?? "(none)"}`);
  }

  // What actually got sent, which settles "is this just an old email?".
  const sent = await prisma.emailLog.findMany({
    where: { recipient: { equals: needle, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: {
      emailType: true,
      subject: true,
      createdAt: true,
      status: true,
      deliveryStatus: true,
    },
  });
  if (sent.length) {
    console.log("");
    console.log("  recent emails to this candidate (newest first):");
    for (const e of sent) {
      console.log(
        `    ${e.createdAt.toISOString()}  ${e.emailType}  ${e.status}/${e.deliveryStatus ?? "unconfirmed"}`
      );
      console.log(`      subject: ${e.subject}`);
    }
    console.log("");
    console.log("  ^ check the timestamp. The branding fix deployed 2026-12-04;");
    console.log("    anything sent before that carries the old name permanently.");
  }
  line();
}

await prisma.$disconnect();
