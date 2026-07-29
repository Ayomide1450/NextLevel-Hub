import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { sendEmail, sendContactFormConfirmation, sendSupportTicketReceivedEmail } from "@/lib/email";
import { NOTIFY_SUPPORT } from "@/lib/email-addresses";
import { isValidEmail } from "@/lib/validate-email";
import { hasValidMxRecord } from "@/lib/email-domain-check";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { uploadContactAttachment, isStorageConfigured } from "@/lib/supabase";
import { checkFileReputation } from "@/lib/virus-scan";
import { escapeHtml } from "@/lib/html-escape";

// POST /api/contact — multipart form data: name, email, subject, category,
// message, and an optional "attachment" file (a screenshot/proof of an
// issue). Switched from JSON to FormData specifically to support the file.
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`contact:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many messages sent — please try again later." }, { status: 429 });

  const formData = await request.formData();
  const name = formData.get("name") as string | null;
  const email = formData.get("email") as string | null;
  const subject = formData.get("subject") as string | null;
  const category = formData.get("category") as string | null;
  const message = formData.get("message") as string | null;
  const attachment = formData.get("attachment") as File | null;

  if (!name || !email || !message) {
    return NextResponse.json({ error: "Name, email, and message are all required." }, { status: 400 });
  }
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  let attachmentPath: string | null = null;
  if (attachment && attachment.size > 0) {
    if (!isStorageConfigured()) {
      return NextResponse.json({ error: "File attachments aren't available right now — please send your message without one, or describe the issue in detail instead." }, { status: 503 });
    }
    try {
      // The only one of this app's four upload endpoints reachable fully
      // unauthenticated, and previously the only one skipping this check.
      const buffer = Buffer.from(await attachment.arrayBuffer());
      const reputation = await checkFileReputation(buffer, attachment.name);
      if (!reputation.safe) {
        return NextResponse.json({ error: `This attachment couldn't be accepted: ${reputation.reason}` }, { status: 400 });
      }
      attachmentPath = await uploadContactAttachment(attachment);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't upload that attachment." }, { status: 400 });
    }
  }

  const resolvedSubject = subject || "General inquiry";
  const resolvedCategory = category || "GENERAL";
  const ticket = await prisma.contactMessage.create({
    data: { name, email, subject: resolvedSubject, category: resolvedCategory, message, attachmentPath },
  });

  const emailIsDeliverable = await hasValidMxRecord(email);

  // Unauthenticated form input — every interpolated value must be escaped
  // before going into this admin-notification HTML email.
  const notifyHtml = `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(email)})${emailIsDeliverable ? "" : " — ⚠️ this email address appears invalid/undeliverable, reply may bounce"} — ${escapeHtml(resolvedCategory)}: <strong>${escapeHtml(resolvedSubject)}</strong></p><p>${escapeHtml(message)}</p>${attachmentPath ? "<p><em>An attachment was included — view it from the admin dashboard.</em></p>" : ""}`;
  sendEmail(NOTIFY_SUPPORT, "New contact form message", notifyHtml).catch((err) => console.error("Support inbox notification failed:", err));
  notifyAllAdmins("New contact form message", notifyHtml).catch((err) => console.error("Admin notification failed:", err));

  const SUPPORT_CATEGORIES = ["ACCOUNT", "BUG", "PAYMENT"];
  if (emailIsDeliverable) {
    if (SUPPORT_CATEGORIES.includes(resolvedCategory)) {
      sendSupportTicketReceivedEmail(email, name, ticket.id, resolvedSubject).catch((err) => console.error("Support ticket confirmation failed:", err));
    } else {
      sendContactFormConfirmation(email, name).catch((err) => console.error("Contact confirmation failed:", err));
    }
  }

  return NextResponse.json({ message: "Sent." });
}
