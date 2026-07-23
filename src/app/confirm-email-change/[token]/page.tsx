import Link from "next/link";
import { prisma } from "@/lib/prisma";
import AuthShell from "@/components/layout/AuthShell";
import ConfirmEmailChange from "./ConfirmEmailChange";

// Read-only page: just checks the token is valid so we can render the right
// UI. Does NOT change the email itself — see /api/account/confirm-email-change
// for why (same link-scanner-safety reasoning as email verification).
export default async function ConfirmEmailChangePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const record = await prisma.emailChangeRequest.findUnique({ where: { token } });

  if (!record || record.expiresAt < new Date()) {
    return (
      <AuthShell title="Link expired" subtitle="Email-change links expire after 1 hour.">
        <p className="text-sm text-ink/65 mb-5">
          Go back to Settings and request the change again.
        </p>
        <Link href="/login" className="text-ink font-semibold text-sm">← Back to log in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm your new email" subtitle={`Finish updating your account to ${record.newEmail}.`}>
      <ConfirmEmailChange token={token} />
    </AuthShell>
  );
}
