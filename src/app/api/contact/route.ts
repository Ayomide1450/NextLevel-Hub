import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyAllAdmins } from "@/lib/admin-notify";
import { sendEmail, sendContactFormConfirmation, sendSupportTicketReceivedEmail } from "@/lib/email";
import { NOTIFY_SUPPORT } from "@/lib/email-addresses";
import { isValidEmail } from "@/lib/validate-email";
import { hasValidMxRecord } from "@/lib/email-domain-check";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// POST /api/contact — { name, email, message }
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`contact:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many messages sent — please try again later." }, { status: 429 });

  const { name, email, subject, category, message } = await request.json();
  if (!name || !email || !message) {
    return NextResponse.json({ error: "Name, email, and message are all required." }, { status: 400 });
  }
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const resolvedSubject = subject || "General inquiry";
  const resolvedCategory = category || "GENERAL";
  const ticket = await prisma.contactMessage.create({
    data: { name, email, subject: resolvedSubject, category: resolvedCategory, message },
  });

  const emailIsDeliverable = await hasValidMxRecord(email);

  const notifyHtml = `<p><strong>${name}</strong> (${email})${emailIsDeliverable ? "" : " — ⚠️ this email address appears invalid/undeliverable, reply may bounce"} — ${resolvedCategory}: <strong>${resolvedSubject}</strong></p><p>${message}</p>`;
  // Real inbox notification per the email architecture, plus keeping every
  // admin account notified so it also surfaces in-app on the admin dashboard.
  sendEmail(NOTIFY_SUPPORT, "New contact form message", notifyHtml).catch((err) => console.error("Support inbox notification failed:", err));
  notifyAllAdmins("New contact form message", notifyHtml).catch((err) => console.error("Admin notification failed:", err));

  // Only attempt the confirmation email if the domain can actually receive
  // mail — sending to a domain with no MX records is guaranteed to bounce
  // and just wastes part of the daily Resend quota for nothing.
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
