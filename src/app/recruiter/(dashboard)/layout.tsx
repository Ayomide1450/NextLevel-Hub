import ClientRedirect from "@/components/ClientRedirect";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import RecruiterShellClient from "@/components/layout/RecruiterShellClient";
import { resolveVerifiedCompany } from "@/lib/recruiter-team";

// Recruiter shell — gated to Role.RECRUITER only. proxy.ts already blocks
// this at the edge based on the JWT's role claim, but that can't see whether
// the User row still exists or its role changed since the token was issued —
// same reasoning as the /app and /admin layouts' own DB-verification checks.
export default async function RecruiterLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) return <ClientRedirect to="/login?callbackUrl=/recruiter/dashboard" />;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, profile: { select: { verificationStatus: true, companyRegDocUrl: true } } },
  });
  if (!user || user.role !== "RECRUITER") return <ClientRedirect to="/app/dashboard" />;

  const canAccessWorkspace =
    user.profile?.verificationStatus === "APPROVED" || (await resolveVerifiedCompany(session.user.id)).ok;
  if (!canAccessWorkspace) return <ClientRedirect to="/recruiter/verify-company" />;

  return <RecruiterShellClient>{children}</RecruiterShellClient>;
}
