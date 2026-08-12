import ClientRedirect from "@/components/ClientRedirect";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import VerifyCompanyForm from "./VerifyCompanyForm";

// Deliberately OUTSIDE the (dashboard) route group — that group's layout
// redirects here whenever verificationStatus is PENDING, so this page must
// not itself be gated by that same layout, or it becomes an infinite loop.
export default async function VerifyCompanyPage() {
  const session = await auth();
  if (!session?.user?.id) return <ClientRedirect to="/recruiter/login" />;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, name: true, profile: { select: { verificationStatus: true, companyRegDocUrl: true, company: true } } },
  });
  if (!user || user.role !== "RECRUITER") return <ClientRedirect to="/app/dashboard" />;
  if (user.profile?.verificationStatus === "APPROVED") return <ClientRedirect to="/recruiter/dashboard" />;

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="max-w-md w-full">
        <VerifyCompanyForm
          companyName={user.profile?.company || ""}
          alreadySubmitted={Boolean(user.profile?.companyRegDocUrl)}
          rejected={user.profile?.verificationStatus === "REJECTED"}
        />
      </div>
    </div>
  );
}
