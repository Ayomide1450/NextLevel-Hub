import { Resend } from "resend";
import { wrapEmailTemplate, toPlainText, ctaButton } from "@/lib/email-template";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const FROM = process.env.EMAIL_FROM || "NextLevel Hub <onboarding@resend.dev>";

export function isEmailConfigured() {
  return resend !== null;
}

/** Sends a plain (unbranded) email — used for admin alerts where the raw content matters more than design. */
export async function sendEmail(to: string, subject: string, html: string) {
  await send(to, subject, html);
}

async function send(to: string, subject: string, html: string) {
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY not set — would have sent "${subject}" to ${to}`);
    return;
  }
  await resend.emails.send({ from: FROM, to, subject, html, text: toPlainText(html) });
}

/** Sends a branded, templated email — used for every user-facing message (verification, reset, welcome, etc.). */
async function sendBranded(to: string, subject: string, preheader: string, bodyHtml: string) {
  await send(to, subject, wrapEmailTemplate({ preheader, bodyHtml }));
}

export async function sendVerificationEmail(to: string, verifyUrl: string) {
  await sendBranded(
    to,
    "Verify your NextLevel Hub email",
    "One quick step to activate your account.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Welcome to NextLevel Hub 👋</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 8px;">
       You're one step from finding scholarships, jobs, grants, and fellowships matched to you.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">Confirm your email to get started:</p>
     ${ctaButton(verifyUrl, "Verify my email")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       This link expires in 24 hours. If you didn't create this account, you can safely ignore this email.
       Don't see this in your main inbox next time? Check your spam or junk folder — it happens.
     </p>`
  );
}

/**
 * Sent right after someone actually clicks the verification link (not at
 * registration) — a personal, low-pressure welcome note rather than another
 * transactional confirmation. Deliberately conversational: an email that
 * only ever says "click this link" reads as automated; one that also
 * explains what's next and invites a reply reads as a real product from
 * real people, which also happens to help avoid spam-folder heuristics that
 * flag purely link-driven emails.
 */
export async function sendWelcomeEmail(to: string, name: string) {
  const firstName = name?.split(" ")[0] || "there";
  await sendBranded(
    to,
    "You're in — welcome to NextLevel Hub",
    "A few quick pointers to get the most out of your account.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Welcome aboard, ${firstName} 🎉</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       Your email's verified and your account is fully active. Here's where to start:
     </p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
       <tr><td style="padding:8px 0;font-size:14px;color:#4a4a48;border-bottom:1px solid #eee;">
         <strong style="color:#12203B;">Complete your profile</strong> — better matches start with a few details about you.
       </td></tr>
       <tr><td style="padding:8px 0;font-size:14px;color:#4a4a48;border-bottom:1px solid #eee;">
         <strong style="color:#12203B;">Try the AI Resume Studio</strong> — get feedback before you apply anywhere.
       </td></tr>
       <tr><td style="padding:8px 0;font-size:14px;color:#4a4a48;">
         <strong style="color:#12203B;">Browse opportunities</strong> — scholarships, remote jobs, grants, and more.
       </td></tr>
     </table>
     ${ctaButton(`${process.env.NEXTAUTH_URL || "http://localhost:3000"}/app/dashboard`, "Go to my dashboard")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       Questions, or something feel confusing? Just reply to this email — a real person reads these.
     </p>`
  );
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  await sendBranded(
    to,
    "Reset your NextLevel Hub password",
    "This link expires in 1 hour.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Reset your password</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">We received a request to reset your password.</p>
     ${ctaButton(resetUrl, "Set a new password")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       This link expires in 1 hour. If you didn't request this, you can safely ignore this email — your password won't change.
     </p>`
  );
}

// Sent when someone requests a "password reset" for an account that was
// created via Google/LinkedIn and has no password yet. Rather than just
// explaining "there's nothing to reset," this gives them a real, working
// link to set one — additive, not a replacement for their existing
// Google/LinkedIn login.
export async function sendSetPasswordEmail(to: string, setUrl: string, provider: string) {
  await sendBranded(
    to,
    "Set a password for your NextLevel Hub account",
    `This account currently signs in with ${provider} — you can add a password too.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Set a password</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 8px;">
       Someone (hopefully you) requested a password for this account.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       This account currently signs in with <strong>${provider}</strong> — it doesn't have a password yet, but you can set one now if you'd like the option to log in either way:
     </p>
     ${ctaButton(setUrl, "Set a password")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       Your ${provider} sign-in keeps working exactly as before either way — this is optional, not a replacement.
       If this wasn't you, no action is needed — nothing changes unless you click the link above.
     </p>`
  );
}

// Sent to the NEW address when someone requests an email change — the email
// only ever actually changes once this exact link is clicked, which is what
// proves the person requesting the change actually controls the new inbox.
export async function sendEmailChangeConfirmation(to: string, confirmUrl: string) {
  await sendBranded(
    to,
    "Confirm your new NextLevel Hub email",
    "One click to finish updating your account email.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Confirm this is your email</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       Someone requested to change a NextLevel Hub account's email to this address. If that was you, confirm below:
     </p>
     ${ctaButton(confirmUrl, "Confirm email change")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       This link expires in 1 hour. If you didn't request this, you can safely ignore this email — nothing changes unless you click the link above.
     </p>`
  );
}

export async function sendAlertEmail(subject: string, bodyHtml: string) {
  const to = process.env.ALERT_EMAIL;
  if (!to) {
    console.warn(`[alert] ALERT_EMAIL not set — would have sent alert "${subject}"`);
    return;
  }
  await send(to, `[NextLevel Hub Alert] ${subject}`, bodyHtml);
}
