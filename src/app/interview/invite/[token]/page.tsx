import type { Metadata } from "next";
import { Suspense } from "react";
import InviteEntryClient from "./InviteEntryClient";

// The landing page for a company-referred candidate arriving from a cold
// invite email. Public — the 32-byte token in the URL plus the 6-digit code
// typed on this page are the only credentials involved, because this person
// has no account here (see src/lib/interview-invite.ts).
export const metadata: Metadata = {
  title: "Your interview invitation | NextLevel Hub",
  // Never indexable: the URL contains a live invite token, and the page is
  // meaningless to anyone but its recipient.
  robots: { index: false, follow: false },
};

export default async function InviteEntryPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Suspense boundary is required, not optional: the client component reads
  // the access code out of the query string via useSearchParams, and Next
  // fails the build on an unwrapped useSearchParams in a statically
  // renderable page.
  return (
    <Suspense fallback={null}>
      <InviteEntryClient token={token} />
    </Suspense>
  );
}
