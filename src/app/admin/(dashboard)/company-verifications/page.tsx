import ClientRedirect from "@/components/ClientRedirect";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { getResumeSignedUrl } from "@/lib/supabase";
import VerificationRow from "./VerificationRow";

export default async function CompanyVerificationsPage() {
  const admin = await getVerifiedAdmin("MANAGER");
  if (!admin) return <ClientRedirect to="/admin" />;

  const pending = await prisma.user.findMany({
    where: { role: "RECRUITER", profile: { verificationStatus: "PENDING", companyRegDocUrl: { not: null } } },
    include: { profile: true },
    orderBy: { createdAt: "asc" },
  });

  const rows = await Promise.all(
    pending.map(async (u) => ({
      id: u.id,
      name: u.name || "Unnamed",
      email: u.email,
      company: u.profile?.company || "Unnamed company",
      docUrl: u.profile?.companyRegDocUrl ? await getResumeSignedUrl(u.profile.companyRegDocUrl) : null,
      natureOfBusiness: u.profile?.natureOfBusiness || null,
      businessAddress: u.profile?.businessAddress || null,
      cacNumber: u.profile?.cacNumber || null,
      tin: u.profile?.tin || null,
      companyWebsite: u.profile?.companyWebsite || null,
      companySocialUrl: u.profile?.companySocialUrl || null,
      submitterRole: u.profile?.submitterRole || null,
    }))
  );

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Company verifications</h2>
      <p className="text-sm text-ink/65 mb-6">Recruiters awaiting CAC document review before they can log in.</p>

      {rows.length === 0 && (
        <div className="bg-muted rounded-2xl p-10 text-center text-sm text-ink/40">Nothing pending review.</div>
      )}

      <div className="space-y-3">
        {rows.map((r) => (
          <VerificationRow key={r.id} {...r} />
        ))}
      </div>
    </div>
  );
}
