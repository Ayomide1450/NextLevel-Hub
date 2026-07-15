import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { logError } from "@/lib/error-log";

/**
 * Emails every admin account (Staff, Manager, and Master alike) about
 * something needing their attention — a new recruiter submission, a contact
 * form message, etc. Sends to each admin's own address (looked up from
 * AdminUser), not the single ALERT_EMAIL used for system health alerts —
 * those are two different audiences.
 *
 * Fire-and-forget in spirit — a failure here shouldn't block the request
 * that triggered it (the submission/message itself already saved to the DB
 * before this runs). But it MUST be logged, not silently swallowed — a
 * previous version used a bare `.catch(() => {})`, which meant "the AI's
 * escalation email isn't reaching admins" had zero trace anywhere to
 * diagnose. Check /admin/health if a notification seems to be missing.
 */
export async function notifyAllAdmins(subject: string, bodyHtml: string): Promise<void> {
  const admins = await prisma.adminUser.findMany({ select: { email: true } });
  if (admins.length === 0) {
    console.warn("notifyAllAdmins called but there are zero AdminUser accounts to notify.");
    return;
  }

  await Promise.all(
    admins.map((a) =>
      sendEmail(a.email, subject, bodyHtml).catch((err) => {
        console.error(`Failed to notify admin ${a.email}:`, err);
        logError("admin-notify", err);
      })
    )
  );
}
