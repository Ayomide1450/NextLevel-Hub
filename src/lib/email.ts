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

// Sent instead of a reset link when someone requests a password reset for an
// account that has no password at all (created via Google/LinkedIn). The web
// response stays generic either way (never reveals via the API itself
// whether an account exists) — but leaving the person with total silence
// and no explanation is a real UX gap, not a security requirement. Only the
// account's actual owner ever sees this, since it only goes to their inbox.
export async function sendOAuthOnlyAccountEmail(to: string, provider: string) {
  await send(
    to,
    "About your NextLevel Hub password reset request",
    `<p>Someone (hopefully you) tried to reset the password for this account.</p>
     <p>This account was created using <strong>${provider}</strong> sign-in and doesn't have a password at all —
     there's nothing to reset. Just use the "${provider}" button on the login page instead.</p>
     <p>If this wasn't you, no action is needed — nothing changes on your account either way.</p>`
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
