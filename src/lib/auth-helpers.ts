import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

/**
 * Returns the signed-in user's id — but only after confirming that id still
 * exists in the database AND that the session's sessionVersion still matches
 * the current one on the User row. Prevents the exact class of bug behind
 * the CoverLetter FK violation: a JWT session (long-lived, stored
 * client-side) can outlive the User row it points to — e.g. after a
 * `prisma db push --force-reset`, a dev seed reset, or an admin deleting the
 * account. Any write route that inserts a row referencing userId should use
 * this instead of trusting session.user.id directly.
 *
 * The sessionVersion check is what makes "invalidate other sessions after a
 * password change" and "log out everywhere" actually work with stateless JWT
 * sessions, which otherwise have no way to be individually revoked: bump
 * User.sessionVersion, and every token issued before that bump fails this
 * check on its very next request — same effect as the user row itself
 * disappearing, from this function's point of view.
 *
 * Returns null if there's no session, the session's user no longer exists,
 * or the version no longer matches — callers should treat all three the
 * same way: respond 401 and let the client redirect to /login.
 */
export async function getVerifiedUserId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, sessionVersion: true },
  });
  if (!user) return null;

  const tokenVersion = (session.user as { sessionVersion?: number }).sessionVersion ?? 0;
  if (user.sessionVersion !== tokenVersion) return null;

  return user.id;
}
