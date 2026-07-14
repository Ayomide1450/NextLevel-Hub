import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";

/**
 * Emails every admin account (Staff, Manager, and Master alike) about
 * something needing their attention — a new recruiter submission, a contact
 * form message, etc. Sends to each admin's own address (looked up from
 * AdminUser), not the single ALERT_EMAIL used for system health alerts —
 * those are two different audiences.
 *
 * Fire-and-forget in spirit — a failure here shouldn't block the request
 * that triggered it (the submission/message itself already saved to the DB
 * before this runs), so callers should not await-and-fail on this.
 */
export async function notifyAllAdmins(subject: string, bodyHtml: string): Promise<void> {
  const admins = await prisma.adminUser.findMany({ select: { email: true } });
  if (admins.length === 0) return;

  await Promise.all(admins.map((a) => sendEmail(a.email, subject, bodyHtml).catch(() => {})));
}
