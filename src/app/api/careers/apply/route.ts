import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail } from "@/lib/validate-email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendEmail, sendCareerApplicationConfirmation } from "@/lib/email";
import { NOTIFY_CAREERS } from "@/lib/email-addresses";
import { escapeHtml } from "@/lib/html-escape";

// POST /api/careers/apply — { name, email, roleType, message, resumeUrl?, coverLetter?, portfolioUrl?, linkedinUrl?, githubUrl?, personalWebsite? }
export async function POST(request: Request) {
  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(`careers-apply:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many submissions — please try again later." }, { status: 429 });

  const { name, email, roleType, message, resumeUrl, coverLetter, portfolioUrl, linkedinUrl, githubUrl, personalWebsite } = await request.json();
  if (!name || !email || !roleType || !message) {
    return NextResponse.json({ error: "Name, email, role type, and message are all required." }, { status: 400 });
  }
  if (!isValidEmail(email)) return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });

  await prisma.careerApplication.create({
    data: {
      name, email, roleType, message,
      resumeUrl: resumeUrl || null,
      coverLetter: coverLetter || null,
      portfolioUrl: portfolioUrl || null,
      linkedinUrl: linkedinUrl || null,
      githubUrl: githubUrl || null,
      personalWebsite: personalWebsite || null,
    },
  });

  // Every field below is unauthenticated, attacker-controlled input — escaped
  // before going into this HTML email so a malicious applicant can't inject
  // arbitrary HTML/links (a fake urgency banner, a phishing link, spoofed
  // content) into internal admin mail just by typing it into the form.
  sendEmail(
    NOTIFY_CAREERS,
    `New career application — ${escapeHtml(roleType)}`,
    `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(email)}) applied for: <strong>${escapeHtml(roleType)}</strong></p>
     <p>${escapeHtml(message)}</p>
     ${coverLetter ? `<p><strong>Cover letter:</strong><br/>${escapeHtml(coverLetter)}</p>` : ""}
     ${resumeUrl ? `<p>Resume: <a href="${escapeHtml(resumeUrl)}">${escapeHtml(resumeUrl)}</a></p>` : ""}
     ${portfolioUrl ? `<p>Portfolio: <a href="${escapeHtml(portfolioUrl)}">${escapeHtml(portfolioUrl)}</a></p>` : ""}
     ${linkedinUrl ? `<p>LinkedIn: <a href="${escapeHtml(linkedinUrl)}">${escapeHtml(linkedinUrl)}</a></p>` : ""}
     ${githubUrl ? `<p>GitHub: <a href="${escapeHtml(githubUrl)}">${escapeHtml(githubUrl)}</a></p>` : ""}
     ${personalWebsite ? `<p>Website: <a href="${escapeHtml(personalWebsite)}">${escapeHtml(personalWebsite)}</a></p>` : ""}`
  ).catch((err) => console.error("Careers notification failed:", err));

  sendCareerApplicationConfirmation(email, name, roleType).catch((err) => console.error("Careers confirmation failed:", err));

  return NextResponse.json({ message: "Submitted." });
}
