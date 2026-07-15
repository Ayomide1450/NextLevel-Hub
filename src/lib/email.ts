import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const FROM = process.env.EMAIL_FROM || "NextLevel Hub <onboarding@resend.dev>";

export function isEmailConfigured() {
  return resend !== null;
}

export async function sendEmail(to: string, subject: string, html: string) {
  await send(to, subject, html);
}

async function send(to: string, subject: string, html: string) {
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY not set — would have sent "${subject}" to ${to}`);
    return;
  }
  await resend.emails.send({ from: FROM, to, subject, html });
}

export async function sendVerificationEmail(to: string, verifyUrl: string) {
  await send(
    to,
    "Verify your NextLevel Hub email",
    `<p>Welcome to NextLevel Hub — one more step.</p>
     <p><a href="${verifyUrl}">Click here to verify your email</a> (expires in 24 hours).</p>
     <p>If you didn't create this account, you can ignore this email.</p>`
  );
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  await send(
    to,
    "Reset your NextLevel Hub password",
    `<p>We received a request to reset your password.</p>
     <p><a href="${resetUrl}">Click here to set a new password</a> (expires in 1 hour).</p>
     <p>If you didn't request this, you can safely ignore this email — your password won't change.</p>`
  );
}

// Sent when someone requests a "password reset" for an account that was
// created via Google/LinkedIn and has no password yet. Rather than just
// explaining "there's nothing to reset," this gives them a real, working
// link to set one — additive, not a replacement for their existing
// Google/LinkedIn login.
export async function sendSetPasswordEmail(to: string, setUrl: string, provider: string) {
  await send(
    to,
    "Set a password for your NextLevel Hub account",
    `<p>Someone (hopefully you) requested a password for this account.</p>
     <p>This account currently signs in with <strong>${provider}</strong> — it doesn't have a password yet, but you
     can set one now if you'd like the option to log in either way going forward:</p>
     <p><a href="${setUrl}">Set a password</a> (expires in 1 hour).</p>
     <p>Your ${provider} sign-in will keep working exactly as before either way — this is optional, not a replacement.</p>
     <p>If this wasn't you, no action is needed — nothing changes on your account unless you click the link above.</p>`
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
