import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import RecruiterSettingsForm from "./RecruiterSettingsForm";

export default async function RecruiterSettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/recruiter/settings");

  const profile = await prisma.profile.findUnique({ where: { userId: session.user.id } });

  return (
    <div className="max-w-lg">
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Settings</h2>
      <RecruiterSettingsForm
        company={profile?.company ?? ""}
        companyLogoUrl={profile?.companyLogoUrl ?? ""}
        companyReplyToEmail={profile?.companyReplyToEmail ?? ""}
      />
    </div>
  );
}
