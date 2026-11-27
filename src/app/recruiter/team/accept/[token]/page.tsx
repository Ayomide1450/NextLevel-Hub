import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import AcceptTeamInviteClient from "./AcceptTeamInviteClient";

export const metadata: Metadata = {
  title: "Join your team | NextLevel Hub",
  robots: { index: false, follow: false },
};

// Deliberately OUTSIDE the (dashboard) group: that layout redirects anyone
// who isn't already an approved recruiter, which is exactly the person
// arriving here. They need to land on the page, be told what's happening,
// and then sign in or sign up.
export default async function AcceptTeamInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await prisma.recruiterTeamInvite.findUnique({
    where: { token },
    select: { email: true },
  });
  return <AcceptTeamInviteClient token={token} invitedEmail={invite?.email ?? null} />;
}
