import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import ProfileForm from "@/components/ui/ProfileForm";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const profile = await prisma.profile.findUnique({ where: { userId: session.user.id } });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Your profile</h2>
      <p className="text-ink/60 text-sm mb-6">Used by the AI to match and recommend opportunities.</p>
      <ProfileForm
        initial={{
          fullName: profile?.fullName || session.user.name || "",
          country: profile?.country || "",
          education: profile?.education || "",
          careerInterests: profile?.careerInterests || [],
        }}
      />
    </div>
  );
}
