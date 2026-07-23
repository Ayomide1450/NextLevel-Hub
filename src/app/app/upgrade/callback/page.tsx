import Link from "next/link";
import { redirect } from "next/navigation";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { confirmAndGrantPremium } from "@/lib/premium";
import { CheckCircle2, XCircle } from "lucide-react";

export default async function UpgradeCallbackPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; trxref?: string }>;
}) {
  const userId = await getVerifiedUserId();
  if (!userId) redirect("/login");

  const { reference, trxref } = await searchParams;
  const ref = reference || trxref;

  if (!ref) redirect("/app/upgrade");

  // Best-effort, instant confirmation for the UI. The webhook is still the
  // authoritative source (it fires server-to-server regardless of whether
  // the user's browser makes it back to this page at all) — this just makes
  // "did it work?" feel immediate instead of waiting on webhook delivery.
  const result = await confirmAndGrantPremium(ref);

  return (
    <div className="max-w-md mx-auto text-center py-16">
      {result.granted ? (
        <>
          <CheckCircle2 size={40} className="text-teal mx-auto mb-4" />
          <h1 className="font-display text-xl font-semibold text-ink mb-2">You&apos;re Premium 🎉</h1>
          <p className="text-sm text-ink/65 mb-6">Unlimited AI Coach, Resume Studio, and cover letters — enjoy.</p>
          <Link href="/app/dashboard" className="bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl inline-block">
            Go to dashboard
          </Link>
        </>
      ) : (
        <>
          <XCircle size={40} className="text-coral mx-auto mb-4" />
          <h1 className="font-display text-xl font-semibold text-ink mb-2">Payment not confirmed</h1>
          <p className="text-sm text-ink/65 mb-6">{result.reason || "Something went wrong."} No charge was applied if this failed.</p>
          <Link href="/app/upgrade" className="text-ink font-semibold text-sm">← Try again</Link>
        </>
      )}
    </div>
  );
}
