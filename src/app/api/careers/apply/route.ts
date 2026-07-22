import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail } from "@/lib/validate-email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendEmail, sendCareerApplicationConfirmation } from "@/lib/email";
import { NOTIFY_CAREERS } from "@/lib/email-addresses";

// POST /api/careers/apply — { name, email, roleType, message, resumeUrl? }
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`careers-apply:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many submissions — please try again later." }, { status: 429 });

  const { name, email, roleType, message, resumeUrl } = await request.json();
  if (!name || !email || !roleType || !message) {
    return NextResponse.json({ error: "Name, email, role type, and message are all required." }, { status: 400 });
  }
  if (!isValidEmail(email)) return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });

  await prisma.careerApplication.create({ data: { name, email, roleType, message, resumeUrl: resumeUrl || null } });

  sendEmail(
    NOTIFY_CAREERS,
    `New career application — ${roleType}`,
    `<p><strong>${name}</strong> (${email}) applied for: <strong>${roleType}</strong></p>
     <p>${message}</p>
     ${resumeUrl ? `<p>Resume/portfolio: <a href="${resumeUrl}">${resumeUrl}</a></p>` : ""}`
  ).catch((err) => console.error("Careers notification failed:", err));

  sendCareerApplicationConfirmation(email, name, roleType).catch((err) => console.error("Careers confirmation failed:", err));

  return NextResponse.json({ message: "Submitted." });
}
