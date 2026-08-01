import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getResumeSignedUrl } from "@/lib/supabase";
import SettingsForm from "./SettingsForm";
import TwoFactorSettings from "@/components/ui/TwoFactorSettings";
import NotificationSettings from "@/components/ui/NotificationSettings";
import TrustedDevicesSettings from "@/components/ui/TrustedDevicesSettings";

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/app/settings");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { profile: true },
  });
  if (!user) redirect("/login");

  const resumeSignedUrl = user.profile?.resumeUrl
    ? await getResumeSignedUrl(user.profile.resumeUrl)
    : null;

  return (
    <div className="max-w-[640px]">
      <h2 className="font-display text-2xl text-ink font-semibold mb-6">Settings</h2>
      <SettingsForm
        name={user.name ?? ""}
        email={user.email}
        image={user.image ?? null}
        gender={user.profile?.gender ?? ""}
        phone={user.profile?.phone ?? ""}
        country={user.profile?.country ?? ""}
        education={user.profile?.education ?? ""}
        careerInterests={user.profile?.careerInterests ?? []}
        portfolioUrl={user.profile?.portfolioUrl ?? ""}
        linkedinUrl={user.profile?.linkedinUrl ?? ""}
        discoverableByRecruiters={user.profile?.discoverableByRecruiters ?? false}
        resumeSignedUrl={resumeSignedUrl}
      />
      <TwoFactorSettings initialEnabled={user.twoFactorEnabled} />
      <TrustedDevicesSettings />
      <NotificationSettings />
    </div>
  );
}
