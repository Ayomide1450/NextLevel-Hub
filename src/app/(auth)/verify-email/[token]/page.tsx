import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { safeTeamInviteCallbackUrl } from "@/lib/safe-callback-url";
import AuthShell from "@/components/layout/AuthShell";
import ConfirmVerification from "./ConfirmVerification";
import ResendFromExpired from "./ResendFromExpired";

// Read-only page: just checks the token is valid so we can render the right
// UI. Does NOT verify the email itself — see /api/auth/verify-email for why.
export default async function VerifyEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const callbackUrl = safeTeamInviteCallbackUrl(typeof query.callbackUrl === "string" ? query.callbackUrl : null);
  const record = await prisma.verificationToken.findUnique({ where: { token } });
  const email = record?.identifier ?? (typeof query.email === "string" ? query.email : null);
  const loginParams = new URLSearchParams();
  if (email) loginParams.set("email", email);
  if (callbackUrl) loginParams.set("callbackUrl", callbackUrl);
  const loginHref = `/login${loginParams.toString() ? `?${loginParams.toString()}` : ""}`;

  if (!record || record.expires < new Date()) {
    return (
      <AuthShell title="Link expired" subtitle="Verification links expire after 24 hours.">
        {record ? (
          <ResendFromExpired email={record.identifier} callbackUrl={callbackUrl} />
        ) : (
          <p className="text-sm text-ink/65 mb-5">
            Request a new one from the login page, or try signing up again with the same email.
          </p>
        )}
        <p className="text-xs text-ink/40 mt-4">
          <Link href={loginHref} className="font-semibold text-ink/65">← Back to log in</Link>
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Confirm your email" subtitle={`Finish setting up ${record.identifier}.`}>
      <ConfirmVerification token={token} email={record.identifier} callbackUrl={callbackUrl} />
    </AuthShell>
  );
}
