import Link from "next/link";
import { prisma } from "@/lib/prisma";
import AuthShell from "@/components/layout/AuthShell";
import ConfirmVerification from "./ConfirmVerification";
import ResendFromExpired from "./ResendFromExpired";

// Read-only page: just checks the token is valid so we can render the right
// UI. Does NOT verify the email itself — see /api/auth/verify-email for why.
export default async function VerifyEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const record = await prisma.verificationToken.findUnique({ where: { token } });

  if (!record || record.expires < new Date()) {
    return (
      <AuthShell title="Link expired" subtitle="Verification links expire after 24 hours.">
        {record ? (
          <ResendFromExpired email={record.identifier} />
        ) : (
          <p className="text-sm text-ink/65 mb-5">
            Request a new one from the login page, or try signing up again with the same email.
          </p>
        )}
        <p className="text-xs text-ink/40 mt-4">
          <Link href="/login" className="font-semibold text-ink/65">← Back to log in</Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm your email" subtitle={`Finish setting up ${record.identifier}.`}>
      <ConfirmVerification token={token} />
    </AuthShell>
  );
}
