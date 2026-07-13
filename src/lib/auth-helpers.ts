import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

/**
 * Returns the signed-in user's id — but only after confirming that id still
 * exists in the database. Prevents the exact class of bug behind the
 * CoverLetter FK violation: a JWT session (long-lived, stored client-side)
 * can outlive the User row it points to — e.g. after a `prisma db push
 * --force-reset`, a dev seed reset, or an admin deleting the account. Any
 * write route that inserts a row referencing userId should use this instead
 * of trusting session.user.id directly.
 *
 * Returns null if there's no session OR the session's user no longer exists
 * — callers should treat both the same way: respond 401 and let the client
 * redirect to /login (their existing cookie will be cleared on next signIn).
 */
export async function getVerifiedUserId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const exists = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true },
  });
  return exists ? session.user.id : null;
}
