import { Resend } from "resend";
import { SESClient, SendEmailCommand, SendRawEmailCommand } from "@aws-sdk/client-ses";
import { prisma } from "@/lib/prisma";
import { wrapEmailTemplate, wrapCompanyEmailTemplate, toPlainText, ctaButton, letterButton } from "@/lib/email-template";
import { FROM_NOREPLY, FROM_SUPPORT, NOTIFY_ADMIN, noreplyAddress } from "@/lib/email-addresses";
import { escapeHtml } from "@/lib/html-escape";
import { buildInterviewIcs, buildGoogleCalendarUrl, DEFAULT_INTERVIEW_DURATION_MINUTES } from "@/lib/ics";
// An email client runs no JavaScript, so a timed assessment's duration has to
// be rendered as a sentence rather than left to a countdown — the same
// constraint the scheduling plan records about spelling out timezone offsets.
import { describeDuration } from "@/lib/assessment-timer";

// Amazon SES is the primary provider. Resend stays wired as a single
// fallback (kept, not removed) — a brand-new SES setup starts in AWS's
// sending sandbox and needs a production-access request before it can mail
// anyone but a verified test address, so having one free safety net under it
// during that window (and for any future SES outage/throttle) costs nothing
// and matches this app's standing reliability philosophy elsewhere (the AI
// provider fallback chain in lib/ai.ts, the Redis circuit breaker). Brevo has
// been removed entirely per the migration — it added a second free-tier
// dependency this app no longer needs once SES is the real primary.
const sesClient =
  process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY && process.env.AWS_REGION
    ? new SESClient({
        region: process.env.AWS_REGION,
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      })
    : null;

// SES emits delivery/bounce/complaint events ONLY for mail sent under a
// configuration set. Without this, the SNS subscription at
// /api/webhooks/email/ses sits confirmed and permanently silent — which
// looks like a broken webhook and is actually SES never having been asked to
// report anything.
//
// Set as an env var rather than relying on the console's "default
// configuration set" for the identity, so the wiring is visible in the repo
// and the same code works on a second environment with its own topic.
// Unset is fine: sends work exactly as before, with no delivery reporting.
const SES_CONFIGURATION_SET = process.env.SES_CONFIGURATION_SET || undefined;

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

export function isEmailConfigured() {
  return sesClient !== null || resend !== null;
}

// content is always the RAW (unencoded) file text/bytes as a string — each
// provider below encodes it however its own API expects.
type EmailAttachment = { filename: string; content: string; contentType?: string };
type ProviderResult = { success: boolean; messageId?: string; error?: string };

/**
 * Why three states and not a boolean.
 *
 * `send()` used to return `{ success: false }` for a duplicate
 * idempotency-key claim as well as for a real provider failure, and every
 * caller read that as "this email did not go out". It is the opposite:
 * DUPLICATE means an identical email was already accepted by a provider.
 *
 * That conflation shipped as a user-visible bug. The recruiter's "remind all"
 * button reported "Reminded 0 candidates. 11 didn't send." for eleven people
 * who had each already been emailed by the automatic sweep — and told the
 * recruiter to chase them by hand. See sendInterviewInviteReminderEmail for
 * the constant-key half of the same bug.
 *
 * `success` is therefore "the candidate has this email" (SENT or DUPLICATE),
 * so no caller reports an already-delivered message as a failure. Callers
 * that need to tell the two apart — anything reporting a per-candidate
 * outcome back to a human — branch on `outcome`.
 */
export type EmailSendOutcome = "SENT" | "DUPLICATE" | "FAILED";
export type EmailSendResult = { success: boolean; outcome: EmailSendOutcome };

/** Sends a plain (unbranded) email — used for admin alerts where the raw content matters more than design. */
export async function sendEmail(to: string, subject: string, html: string) {
  await send(to, subject, html, FROM_NOREPLY, undefined, "GENERIC");
}

// CRLF stripped from anything that ends up in a mail header (To/From/
// Subject) — the standard SMTP header-injection guard. Most of these values
// are server-controlled, but a few (the new address in an email-change
// request, in particular) trace back to user input, so this is defense in
// depth rather than a purely theoretical concern.
function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

// Buckets a raw provider error into a small, safe set of categories for
// EmailLog.errorType — never the raw provider error string itself, which can
// contain account-identifying detail (see the "don't log unnecessary
// sensitive content" requirement this was built against).
function classifyError(error?: string): string {
  if (!error) return "UNKNOWN";
  const lower = error.toLowerCase();
  if (lower.includes("not configured")) return "NOT_CONFIGURED";
  if (lower.includes("sandbox")) return "SANDBOX_RESTRICTED"; // SES-specific: recipient not a verified address yet
  if (lower.includes("timeout") || lower.includes("timed out")) return "TIMEOUT";
  if (lower.includes("throttl") || lower.includes("rate")) return "RATE_LIMITED";
  if (lower.includes("invalid") && /recipient|address|email/.test(lower)) return "INVALID_RECIPIENT";
  return "PROVIDER_ERROR";
}

// Builds a minimal multipart/mixed raw MIME message — only needed for
// attachments (SES's simple SendEmailCommand has no attachment support;
// SendRawEmailCommand is the only path that does). The one real caller today
// is the interview .ics invite.
function buildRawMimeMessage(
  to: string,
  from: string,
  subject: string,
  html: string,
  text: string,
  attachments: EmailAttachment[],
  replyTo?: string
): string {
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const boundary = `----=_NLH_MIXED_${stamp}`;
  const altBoundary = `----=_NLH_ALT_${stamp}`;
  const lines: string[] = [
    `From: ${from}`,
    `To: ${to}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    "",
    `--${altBoundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    "",
    text,
    "",
    `--${altBoundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    "",
    html,
    "",
    `--${altBoundary}--`,
  ];
  for (const a of attachments) {
    lines.push(
      `--${boundary}`,
      `Content-Type: ${a.contentType || "application/octet-stream"}; name="${a.filename}"`,
      `Content-Transfer-Encoding: base64`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "",
      Buffer.from(a.content, "utf-8").toString("base64").replace(/(.{76})/g, "$1\n"),
      ""
    );
  }
  lines.push(`--${boundary}--`);
  return lines.join("\r\n");
}

async function sendViaSES(
  to: string,
  subject: string,
  html: string,
  from: string,
  attachments?: EmailAttachment[],
  replyTo?: string
): Promise<ProviderResult> {
  if (!sesClient) return { success: false, error: "SES not configured" };
  const safeTo = sanitizeHeaderValue(to);
  const safeSubject = sanitizeHeaderValue(subject);
  const safeFrom = sanitizeHeaderValue(from);
  const safeReplyTo = replyTo ? sanitizeHeaderValue(replyTo) : undefined;
  try {
    if (attachments?.length) {
      const raw = buildRawMimeMessage(safeTo, safeFrom, safeSubject, html, toPlainText(html), attachments, safeReplyTo);
      const res = await sesClient.send(
        new SendRawEmailCommand({
          RawMessage: { Data: Buffer.from(raw, "utf-8") },
          ...(SES_CONFIGURATION_SET ? { ConfigurationSetName: SES_CONFIGURATION_SET } : {}),
        })
      );
      return { success: true, messageId: res.MessageId };
    }
    const res = await sesClient.send(
      new SendEmailCommand({
        Source: safeFrom,
        Destination: { ToAddresses: [safeTo] },
        ...(SES_CONFIGURATION_SET ? { ConfigurationSetName: SES_CONFIGURATION_SET } : {}),
        ...(safeReplyTo ? { ReplyToAddresses: [safeReplyTo] } : {}),
        Message: {
          Subject: { Data: safeSubject, Charset: "UTF-8" },
          Body: {
            Html: { Data: html, Charset: "UTF-8" },
            Text: { Data: toPlainText(html), Charset: "UTF-8" },
          },
        },
      })
    );
    return { success: true, messageId: res.MessageId };
  } catch (err) {
    console.error("SES send error:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown SES error" };
  }
}

async function sendViaResend(
  to: string,
  subject: string,
  html: string,
  from: string,
  attachments?: EmailAttachment[],
  replyTo?: string
): Promise<ProviderResult> {
  if (!resend) return { success: false, error: "Resend not configured" };
  try {
    const res = await resend.emails.send({
      from: sanitizeHeaderValue(from),
      ...(replyTo ? { replyTo: sanitizeHeaderValue(replyTo) } : {}),
      to: sanitizeHeaderValue(to),
      subject: sanitizeHeaderValue(subject),
      html,
      text: toPlainText(html),
      ...(attachments?.length
        ? { attachments: attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content, "utf-8"), contentType: a.contentType })) }
        : {}),
    });
    if (res.error) return { success: false, error: res.error.message };
    return { success: true, messageId: res.data?.id };
  } catch (err) {
    console.error("Resend send error:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown Resend error" };
  }
}

/**
 * SES is tried first; Resend is the fallback if SES isn't configured or the
 * send fails. `emailType` identifies which template this is (see EmailLog),
 * and an optional `idempotencyKey` prevents a retried request from sending a
 * duplicate — claimed atomically via EmailLog.idempotencyKey's unique
 * constraint *before* a provider is ever called, so a claim race can only
 * ever let one of two concurrent identical requests through.
 */
async function send(
  to: string,
  subject: string,
  html: string,
  from: string = FROM_NOREPLY,
  attachments: EmailAttachment[] | undefined,
  emailType: string,
  idempotencyKey?: string,
  // Where a reply should go, when it isn't the From address. Lets a
  // recruiter-triggered email read as the hiring company's own — "Verisca
  // Hiring <noreply@…>" with replies landing in the company's real inbox —
  // without that company having to publish DKIM/SPF for our sender, which
  // is the only way a true custom From would work (SES and Resend both
  // refuse an unverified From identity outright rather than degrading).
  replyTo?: string
): Promise<EmailSendResult> {
  let logId: string | null = null;
  if (idempotencyKey) {
    try {
      const row = await prisma.emailLog.create({
        data: { emailType, recipient: to, subject, provider: "PENDING", status: "PENDING", idempotencyKey },
      });
      logId = row.id;
    } catch {
      // Unique-constraint violation — another call already claimed this
      // exact key, in flight or already sent. Expected for a retried
      // request, not an error worth logging as one.
      //
      // Reported as DUPLICATE rather than a failure: the recipient already
      // has this email, and saying otherwise sends a human chasing something
      // that already happened. See EmailSendOutcome.
      console.warn(`[email] Skipping duplicate send for idempotency key "${idempotencyKey}" ("${subject}" to ${to}).`);
      return { success: true, outcome: "DUPLICATE" };
    }
  }

  let result = await sendViaSES(to, subject, html, from, attachments, replyTo);
  let provider = "SES";
  if (!result.success) {
    console.error(`[email] SES send failed, falling back to Resend: ${result.error}`);
    result = await sendViaResend(to, subject, html, from, attachments, replyTo);
    provider = "RESEND";
  }
  if (!result.success) {
    console.error(`[email] Both SES and Resend failed (or neither configured) — "${subject}" to ${to} was NOT sent.`);
  }

  const logData = {
    provider,
    status: result.success ? "SENT" : "FAILED",
    providerMessageId: result.messageId ?? null,
    errorType: result.success ? null : classifyError(result.error),
    sentAt: result.success ? new Date() : null,
  };

  try {
    if (logId) {
      await prisma.emailLog.update({ where: { id: logId }, data: logData });
    } else {
      await prisma.emailLog.create({ data: { emailType, recipient: to, subject, idempotencyKey: idempotencyKey ?? null, ...logData } });
    }
  } catch (err) {
    // Logging itself must never be why an email send "fails" from the
    // caller's point of view — same fire-and-forget-safe contract as before.
    console.error("[email] Failed to write EmailLog:", err);
  }

  return { success: result.success, outcome: result.success ? "SENT" : "FAILED" };
}

/** Sends a branded, templated email — used for every user-facing message (verification, reset, welcome, etc.). */
async function sendBranded(
  to: string,
  subject: string,
  preheader: string,
  bodyHtml: string,
  from: string = FROM_NOREPLY,
  attachments: EmailAttachment[] | undefined,
  emailType: string,
  idempotencyKey?: string,
  replyTo?: string
): Promise<EmailSendResult> {
  return send(to, subject, wrapEmailTemplate({ preheader, bodyHtml }), from, attachments, emailType, idempotencyKey, replyTo);
}

export async function sendVerificationEmail(to: string, verifyUrl: string, code: string) {
  await sendBranded(
    to,
    "Verify your NextLevel Hub email",
    "One quick step to activate your account.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Welcome to NextLevel Hub 👋</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 8px;">
       You're one step from finding scholarships, jobs, grants, and fellowships matched to you.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">Confirm your email to get started:</p>
     ${ctaButton(verifyUrl, "Verify my email")}
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:20px 0;">
       <tr><td style="padding:14px 16px;text-align:center;">
         <p style="font-size:12px;color:#8a8a85;margin:0 0 4px;">Prefer to type a code instead of clicking a link?</p>
         <p style="font-size:26px;font-weight:700;color:#12203B;letter-spacing:0.15em;margin:0;">${code}</p>
       </td></tr>
     </table>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       Both expire in 24 hours. If you didn't create this account, you can safely ignore this email.
       Don't see this in your main inbox next time? Check your spam or junk folder — it happens.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "VERIFICATION",
    `verification:${code}`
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
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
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
     </p>`,
    FROM_NOREPLY,
    undefined,
    "WELCOME"
  );
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  const token = resetUrl.split("/").pop();
  await sendBranded(
    to,
    "Reset your NextLevel Hub password",
    "This link expires in 1 hour.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Reset your password</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">We received a request to reset your password.</p>
     ${ctaButton(resetUrl, "Set a new password")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       This link expires in 1 hour. If you didn't request this, you can safely ignore this email — your password won't change.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "PASSWORD_RESET",
    token ? `password-reset:${token}` : undefined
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
     </p>`,
    FROM_NOREPLY,
    undefined,
    "SET_PASSWORD"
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
     </p>`,
    FROM_NOREPLY,
    undefined,
    "EMAIL_CHANGE_CONFIRMATION"
  );
}

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

/**
 * Application status change — the tone here matters most for REJECTED, since
 * that's the one a real person reads while disappointed. Genuinely warm, not
 * a form-letter brush-off, and never implies something was wrong with them —
 * competitive processes have more strong candidates than open positions,
 * which is simply true and doesn't require flattery to say honestly.
 *
 * `applicationId` is optional (older/untracked callers don't need to change)
 * — when passed, it's what makes this send idempotent against retries.
 */
export async function sendApplicationStatusEmail(
  to: string,
  candidateName: string,
  jobTitle: string,
  orgName: string,
  status: "INTERVIEW" | "FINAL_INTERVIEW" | "OFFER" | "REJECTED",
  recruiterMessage?: string | null,
  applicationId?: string
) {
  const firstName = escapeHtml(candidateName?.split(" ")[0] || "there");
  // jobTitle/orgName/recruiterMessage all trace back to recruiter-authored
  // input (job postings, free-text messages to candidates). Escaped variants
  // for the HTML body only — subject/preheader are plain text (mail clients
  // render them as-is, not as HTML), so escaping THOSE would incorrectly
  // show literal "&amp;"-style entities to the recipient instead of
  // preventing anything.
  const safeJobTitle = escapeHtml(jobTitle);
  const safeOrgName = escapeHtml(orgName);
  const safeRecruiterMessage = recruiterMessage ? escapeHtml(recruiterMessage) : recruiterMessage;
  const idempotencyKey = applicationId ? `app-status:${applicationId}:${status}` : undefined;

  if (status === "INTERVIEW" || status === "FINAL_INTERVIEW") {
    const isFinal = status === "FINAL_INTERVIEW";
    await sendBranded(
      to,
      `You've been moved to ${isFinal ? "the final interview" : "interview"} stage — ${jobTitle}`,
      `${orgName} would like to speak with you.`,
      `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Good news, ${firstName} 🎉</h1>
       <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
         <strong style="color:#12203B;">${safeOrgName}</strong> has moved your application for
         <strong style="color:#12203B;">${safeJobTitle}</strong> to ${isFinal ? "the <strong>final</strong> interview stage" : "the interview stage"}.
       </p>
       ${safeRecruiterMessage ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;background:#faf7ee;border-radius:10px;padding:14px 16px;margin:0 0 16px;">${safeRecruiterMessage}</p>` : ""}
       <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
         Keep an eye on your dashboard — scheduling details will appear there once the recruiter sets a time.
       </p>
       ${ctaButton(`${APP_URL}/app/applications`, "View my applications")}`,
      FROM_NOREPLY,
      undefined,
      "APPLICATION_STATUS",
      idempotencyKey
    );
    return;
  }

  if (status === "OFFER") {
    await sendBranded(
      to,
      `You have an offer — ${jobTitle}`,
      `${orgName} would like to offer you the role.`,
      `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Congratulations, ${firstName} 🎊</h1>
       <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
         <strong style="color:#12203B;">${safeOrgName}</strong> has extended you an offer for
         <strong style="color:#12203B;">${safeJobTitle}</strong>.
       </p>
       ${safeRecruiterMessage ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;background:#faf7ee;border-radius:10px;padding:14px 16px;margin:0 0 16px;">${safeRecruiterMessage}</p>` : ""}
       ${ctaButton(`${APP_URL}/app/applications`, "View details")}`,
      FROM_NOREPLY,
      undefined,
      "APPLICATION_STATUS",
      idempotencyKey
    );
    return;
  }

  // REJECTED
  await sendBranded(
    to,
    `An update on your application — ${jobTitle}`,
    `A decision has been made on your application.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Hi ${firstName},</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       Thank you for taking the time to apply to <strong style="color:#12203B;">${safeJobTitle}</strong> at
       <strong style="color:#12203B;">${safeOrgName}</strong>. After careful review, they've decided to move
       forward with other candidates for this particular role.
     </p>
     ${safeRecruiterMessage ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;background:#f7f7f5;border-radius:10px;padding:14px 16px;margin:0 0 16px;font-style:italic;">${safeRecruiterMessage}</p>` : ""}
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       This isn't a reflection of your potential — hiring decisions come down to fit for one specific role
       at one specific moment, and that's genuinely outside anyone's control on either side. We'd encourage
       you to keep exploring; there are new opportunities on NextLevel Hub regularly.
     </p>
     ${ctaButton(`${APP_URL}/app/opportunities`, "Browse opportunities")}`,
    FROM_NOREPLY,
    undefined,
    "APPLICATION_STATUS",
    idempotencyKey
  );
}

// scheduledAt/durationMinutes drive the .ics attachment and "Add to Google
// Calendar" link — dateTimeLabel stays a separately-formatted string since
// callers already build it with their own round-number prefix (see
// schedule-interview/route.ts), and reformatting a Date here would risk
// disagreeing with what's shown in-app for the same event. `applicationId`
// is optional and, when passed, makes this send idempotent per (application,
// scheduled time) — a genuine reschedule (different scheduledAt) still gets
// its own email, only an exact retry is deduped.
export async function sendInterviewScheduledEmail(
  to: string,
  candidateName: string,
  jobTitle: string,
  orgName: string,
  dateTimeLabel: string,
  roomUrl: string,
  scheduledAt: Date,
  durationMinutes: number = DEFAULT_INTERVIEW_DURATION_MINUTES,
  applicationId?: string
) {
  const firstName = escapeHtml(candidateName?.split(" ")[0] || "there");
  const icsTitle = `Interview: ${jobTitle} at ${orgName}`;
  const icsDescription = `Interview for ${jobTitle} at ${orgName}. Join here: ${roomUrl}`;
  const googleCalendarUrl = buildGoogleCalendarUrl({ title: icsTitle, description: icsDescription, location: roomUrl, start: scheduledAt, durationMinutes });
  const icsContent = buildInterviewIcs({
    uid: `interview-${scheduledAt.getTime()}-${to}@nextlevelhub.xyz`,
    title: icsTitle,
    description: icsDescription,
    location: roomUrl,
    start: scheduledAt,
    durationMinutes,
  });

  await sendBranded(
    to,
    `Interview scheduled — ${jobTitle}`,
    `Your interview with ${orgName} is confirmed.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Your interview is set, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       <strong style="color:#12203B;">${escapeHtml(orgName)}</strong> has scheduled your interview for
       <strong style="color:#12203B;">${escapeHtml(jobTitle)}</strong>.
     </p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:0 0 20px;">
       <tr><td style="padding:14px 16px;font-size:14px;color:#12203B;font-weight:600;">${escapeHtml(dateTimeLabel)}</td></tr>
     </table>
     ${ctaButton(roomUrl, "Join the interview")}
     <p style="font-size:13px;margin:14px 0 0;"><a href="${googleCalendarUrl}" style="color:#0f766e;font-weight:600;text-decoration:none;">+ Add to Google Calendar</a> — or open the attached invite to add it to Outlook, Apple Calendar, or any other calendar app.</p>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:14px 0 0;">This link becomes active at your scheduled time — no account or download needed.</p>`,
    FROM_NOREPLY,
    [{ filename: "interview.ics", content: icsContent, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
    "INTERVIEW_SCHEDULED",
    applicationId ? `interview-scheduled:${applicationId}:${scheduledAt.getTime()}` : undefined
  );
}

// recruiterMessage traces back to a recruiter's own free-text input —
// escaped, same reasoning as the recruiterMessage handling in
// sendApplicationStatusEmail above.
export async function sendCandidateInviteEmail(to: string, candidateName: string, jobTitle: string, orgName: string, opportunityUrl: string, recruiterMessage?: string | null) {
  const firstName = escapeHtml(candidateName?.split(" ")[0] || "there");
  const safeMessage = recruiterMessage ? escapeHtml(recruiterMessage) : null;
  await sendBranded(
    to,
    `${orgName} invited you to apply — ${jobTitle}`,
    `A recruiter found your profile and thinks you'd be a great fit.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">You've been invited to apply, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       <strong style="color:#12203B;">${escapeHtml(orgName)}</strong> found your profile through candidate search
       and would like to invite you to apply for <strong style="color:#12203B;">${escapeHtml(jobTitle)}</strong>.
     </p>
     ${safeMessage ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;background:#faf7ee;border-radius:10px;padding:14px 16px;margin:0 0 16px;">${safeMessage}</p>` : ""}
     ${ctaButton(opportunityUrl, "View the role")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">You're receiving this because your profile is set to discoverable in your NextLevel Hub settings — turn it off any time.</p>`,
    FROM_NOREPLY,
    undefined,
    "CANDIDATE_INVITE"
  );
}

export async function sendScreeningInterviewInviteEmail(to: string, candidateName: string, jobTitle: string, orgName: string, interviewUrl: string) {
  const firstName = escapeHtml(candidateName?.split(" ")[0] || "there");
  await sendBranded(
    to,
    `Complete a quick AI screening interview — ${jobTitle}`,
    `${orgName} wants to move your application forward with a short AI-guided interview.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">A quick next step, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       <strong style="color:#12203B;">${escapeHtml(orgName)}</strong> would like you to complete a short AI-guided
       screening interview for <strong style="color:#12203B;">${escapeHtml(jobTitle)}</strong> — a few spoken
       questions, at your own pace, whenever works for you.
     </p>
     ${ctaButton(interviewUrl, "Start the interview")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">Your answers are scored by AI to help the recruiter triage applications faster — it's one input among several, not an automatic decision.</p>`,
    FROM_NOREPLY,
    undefined,
    "SCREENING_INTERVIEW_INVITE"
  );
}

/**
 * The company-referred interview invite (see InterviewInvite in
 * schema.prisma). Distinct from sendScreeningInterviewInviteEmail above,
 * which goes to someone who already has an account here and applied to a
 * posting: this recipient has never heard of NextLevel Hub, was approached
 * on LinkedIn by the company, and has no account — so the email has to
 * explain, briefly, what this platform is and why they're being sent here.
 *
 * `interviewUrl` is expected to already carry the access code as a query
 * param, so the button alone gets them in: clicking a link from this email
 * is itself proof they control the inbox, which is the only thing a
 * separately-typed code was really establishing. The code is still printed
 * at the bottom as a fallback for email clients that mangle long URLs.
 */
export async function sendCompanyInterviewInviteEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  interviewUrl: string,
  code: string,
  expiresLabel: string,
  // Reply-To is the hiring company's own inbox (resolveCompanySender, resolved
  // from the workspace owner) so a candidate replying to their first invite
  // reaches the company, not the individual recruiter who sent it — and not
  // our no-reply From address. Same rule every later stage email follows.
  options: { replyToEmail?: string | null } = {}
): Promise<{ success: boolean }> {
  const { replyToEmail = null } = options;
  const firstName = escapeHtml(candidateName?.split(" ")[0] || "there");
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  // Leads with "shortlisted" rather than "here's a link": this lands in the
  // inbox of someone who has never heard of NextLevel Hub, so the first
  // thing it has to answer is "why am I being emailed by a platform I don't
  // know?" — the answer being that the company they spoke to has moved them
  // forward. Without that framing it reads like an unsolicited assessment
  // request, which is the fastest way to get ignored or marked as spam.
  // Kept deliberately short and scannable. The previous version ran to six
  // paragraphs of prose and buried the button two screens down on a phone;
  // nobody reads that, and length made it feel more like a marketing blast
  // than a genuine invitation from a hiring company. The facts a candidate
  // actually needs are: who, what role, how long, camera on, and one button.
  // Everything else is a labelled detail row or a footnote.
  return sendBranded(
    to,
    `Interview Invitation – ${roleTitle} at ${companyName}`,
    `${companyName} has shortlisted you for ${roleTitle}. Your interview link expires in 48 hours.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 14px;">You have been shortlisted</h1>
     <p style="font-size:15px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       ${firstName}, <strong style="color:#12203B;">${safeCompany}</strong> has shortlisted you for the
       <strong style="color:#12203B;">${safeRole}</strong> role and invites you to a short first-round interview.
     </p>

     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:0 0 22px;">
       <tr><td style="padding:16px 18px;">
         <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13.5px;color:#4a4a48;line-height:1.5;">
           <tr>
             <td style="padding:0 0 7px;width:84px;color:#8a8a85;">Format</td>
             <td style="padding:0 0 7px;">Spoken questions from an AI interviewer, one at a time</td>
           </tr>
           <tr>
             <td style="padding:0 0 7px;color:#8a8a85;">Length</td>
             <td style="padding:0 0 7px;">About 15 minutes, whenever suits you</td>
           </tr>
           <tr>
             <td style="padding:0 0 7px;color:#8a8a85;">You need</td>
             <td style="padding:0 0 7px;">A working camera and microphone</td>
           </tr>
           <tr>
             <td style="padding:0;color:#8a8a85;">Recorded</td>
             <td style="padding:0;">Yes &mdash; your answers are shared with ${safeCompany}</td>
           </tr>
         </table>
       </td></tr>
     </table>

     ${ctaButton(interviewUrl, "Begin interview")}

     <p style="font-size:13px;color:#8a8a85;line-height:1.6;margin:18px 0 0;">
       No account needed &mdash; the button above takes you straight in.
     </p>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:10px 0 0;">
       ${safeCompany} runs its first-level interviews through NextLevel Hub. Your answers are scored with AI
       assistance and reviewed by us in order to make appropriate hiring decisions.
       <strong style="color:#4a4a48;">This interview link will expire in the next 48 hours</strong>
       (${escapeHtml(expiresLabel)}).
     </p>
     <p style="font-size:12px;color:#b0b0a8;line-height:1.6;margin:10px 0 0;">
       Button not working? Enter code <strong style="color:#8a8a85;font-family:monospace;letter-spacing:1px;">${escapeHtml(code)}</strong> at the link above.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "COMPANY_INTERVIEW_INVITE",
    undefined,
    replyToEmail ?? undefined
  );
}

/**
 * Sent to a company-referred candidate the moment they finish. Closes the
 * loop for someone who just spoke to a machine for fifteen minutes and
 * otherwise has no idea whether it registered — silence after that is the
 * single most common complaint about automated screening.
 *
 * Deliberately says nothing about how they did. The score and the integrity
 * flags belong to the hiring company; telling a candidate "you scored 61"
 * for a live application they haven't heard back on would be both unkind
 * and misleading about who decides.
 */
export async function sendInterviewCompletedEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  // Company inbox, same as the invite — a candidate with a follow-up question
  // after finishing must reach the hiring company, not a no-reply address.
  options: {
    replyToEmail?: string | null;
    /**
     * A live interview this candidate has ALREADY booked, if any.
     *
     * Load-bearing. Reported from production: a candidate with a Saturday
     * interview booked sat the recorded one, and this email — which never
     * mentioned the booking — read as "your Saturday interview has been
     * recorded and is under review". Two interviews exist at that moment and
     * a message naming only one of them is read as being about the other.
     * So when a booking exists, this email must say it still stands.
     */
    scheduledFinalInterviewAt?: Date | null;
    /**
     * How many questions they answered, and how many were set.
     *
     * The second production report: a candidate ended the recorded interview
     * after 1 of 2 questions and was told "it came through successfully and
     * there is nothing further for you to do." It had not, and there was.
     * Ending early and finishing are different events and this email was the
     * only thing either of them sent, so it has to tell them apart — while
     * they can still do something about it.
     */
    answeredCount?: number | null;
    targetQuestions?: number | null;
  } = {}
): Promise<{ success: boolean }> {
  const {
    replyToEmail = null,
    scheduledFinalInterviewAt = null,
    answeredCount = null,
    targetQuestions = null,
  } = options;
  const endedEarly =
    typeof answeredCount === "number" &&
    typeof targetQuestions === "number" &&
    answeredCount > 0 &&
    answeredCount < targetQuestions;
  const safeName = escapeHtml(candidateName?.trim() || "there");
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);
  const booked = scheduledFinalInterviewAt
    ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;background:#F3F7F4;border-left:3px solid #2F6B4F;padding:12px 14px;">
         <strong style="color:#12203B;">This does not affect the interview you have booked.</strong>
         Your live interview on ${escapeHtml(scheduledFinalInterviewAt.toUTCString())} still goes ahead as
         arranged &mdash; the message above is only about the recorded questions you just finished.
       </p>`
    : "";

  return sendBranded(
    to,
    // Names the recorded interview in the subject precisely because a
    // candidate may have a live one booked at the same time.
    `Recorded interview received | ${roleTitle}, ${companyName}`,
    `We have your recorded interview for ${roleTitle} at ${companyName}.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 16px;">We have your recorded interview</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">Dear ${safeName},</p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       ${
         endedEarly
           ? `We received your recorded answers for the <strong style="color:#12203B;">${safeRole}</strong> position at <strong style="color:#12203B;">${safeCompany}</strong>. You answered <strong style="color:#12203B;">${answeredCount} of ${targetQuestions}</strong> questions &mdash; the interview was ended before the rest.`
           : `Thank you for completing the recorded interview for the <strong style="color:#12203B;">${safeRole}</strong> position at <strong style="color:#12203B;">${safeCompany}</strong>. It came through successfully and there is nothing further for you to do with it.`
       }
     </p>
     ${
       endedEarly
         ? `<p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;background:#FDF6EC;border-left:3px solid #B07D2B;padding:12px 14px;">
              <strong style="color:#12203B;">If you did not mean to stop there</strong>, reply to this email
              and tell us &mdash; we can look at giving you another go at it. Say so now rather than later:
              it is read alongside your answers.
            </p>`
         : ""
     }
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       Our hiring team will review it and be in touch about the next steps. If those include speaking with
       us directly, that will be arranged separately &mdash; so this is not the end of the process.
     </p>
     ${booked}
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       Thank you again for considering ${safeCompany} as your next opportunity.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       Warm regards,<br />
       Hiring Team<br />
       <strong style="color:#12203B;">${safeCompany}</strong>
     </p>`,
    FROM_NOREPLY,
    undefined,
    "INTERVIEW_COMPLETED",
    undefined,
    replyToEmail ?? undefined
  );
}

/**
 * Closes out a candidate whose interview or assessment window passed without
 * them finishing it.
 *
 * Deliberately NOT the ordinary rejection email, and the difference is not
 * cosmetic. A rejection says a hiring decision was made about this person; it
 * wasn't. Nobody assessed them, because there was nothing to assess. Sending
 * the standard "we have decided to move forward with other candidates" would
 * state something untrue about them, and that is the kind of untruth a
 * candidate remembers and repeats.
 *
 * The wording is bounded by one more thing: **we do not know whose fault it
 * was.** This app has a whole feature (InterviewIssueReport) that exists
 * because candidates told us our own TTS had failed mid-interview. So this
 * email records a fact — the window closed, the interview wasn't completed —
 * and attributes nothing. No "you failed to", no "unfortunately you did not
 * take the opportunity", no implication of disinterest. It also leaves the
 * door open via the company's reply-to, because the one person who knows
 * whether something broke is the recipient.
 */
export async function sendInterviewNotCompletedEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  options: {
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
    isAssessment?: boolean;
    inviteId?: string | null;
  } = {}
): Promise<EmailSendResult> {
  const { replyToEmail = null, isAssessment = false, inviteId = null } = options;
  const safeName = escapeHtml(candidateName?.trim() || "there");
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);
  const what = isAssessment ? "assessment" : "interview";

  return sendBranded(
    to,
    `Update on your application | ${roleTitle}, ${companyName}`,
    `Your ${what} for ${roleTitle} at ${companyName} was not completed before the deadline.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 16px;">Update on your application</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">Dear ${safeName},</p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       Thank you for your interest in the <strong style="color:#12203B;">${safeRole}</strong> position at
       <strong style="color:#12203B;">${safeCompany}</strong>.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       The window for your ${what} has now closed, and we did not receive a completed submission. As a
       result, we are unable to take your application further on this occasion, and we have closed it.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       We appreciate this may be for reasons outside your control. If you experienced a technical problem,
       or if your circumstances changed, you are welcome to reply to this email and let us know.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       We wish you every success with your search, and we would be glad to hear from you about future
       openings at ${safeCompany}.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       Kind regards,<br />
       Hiring Team<br />
       <strong style="color:#12203B;">${safeCompany}</strong>
     </p>`,
    FROM_NOREPLY,
    undefined,
    "INTERVIEW_NOT_COMPLETED",
    // One per invite, forever. This is a closing message; a duplicate would
    // tell somebody twice that they missed something. Keyed on the invite
    // when the caller has one, because the recipient/role/company triple
    // repeats when a recruiter re-invites the same person to the same role —
    // and the second close-out is a different event they are owed.
    inviteId
      ? `interview-not-completed:${inviteId}`
      : `interview-not-completed:${to}:${roleTitle}:${companyName}`,
    replyToEmail ?? undefined
  );
}

/**
 * Invites a colleague into a recruiter's hiring workspace, so they can see
 * candidate AI interview reports.
 *
 * Unlike the candidate invite, the link alone grants nothing: the recipient
 * still has to sign in (or sign up) as a real recruiter account before the
 * membership is created. That's why there's no second-factor code here.
 */
export async function sendRecruiterTeamInviteEmail(
  to: string,
  inviterName: string,
  companyName: string,
  acceptUrl: string,
  accessLevel: string
): Promise<{ success: boolean }> {
  const safeInviter = escapeHtml(inviterName);
  const safeCompany = escapeHtml(companyName);
  const canInvite = accessLevel !== "VIEWER";

  return sendBranded(
    to,
    `${inviterName} invited you to ${companyName} on NextLevel Hub`,
    `Join your team's hiring workspace to review candidate interview results.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 14px;">You've been added to ${safeCompany}</h1>
     <p style="font-size:15px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       <strong style="color:#12203B;">${safeInviter}</strong> has invited you to join the
       <strong style="color:#12203B;">${safeCompany}</strong> hiring workspace on NextLevel Hub.
     </p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       You'll be able to review candidates' AI interview results — scores, transcripts, recordings, and
       integrity notes${canInvite ? ", and invite candidates to interview yourself" : ""}.
     </p>
     ${ctaButton(acceptUrl, "Join the team")}
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:18px 0 0;">
       You'll be asked to sign in, or create a recruiter account, before joining. You don't need to verify the
       company again &mdash; you inherit ${safeCompany}'s verification. This invitation expires in 14 days.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "RECRUITER_TEAM_INVITE"
  );
}

export async function sendCompanyVerificationEmail(to: string, recruiterName: string, approved: boolean): Promise<{ success: boolean }> {
  const firstName = escapeHtml(recruiterName?.split(" ")[0] || "there");
  if (approved) {
    return sendBranded(
      to,
      "Your company has been verified",
      "You can now post jobs and manage applicants.",
      `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">You're all set, ${firstName} ✓</h1>
       <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
         Your company registration has been reviewed and approved. You can now log in, post jobs, and
         start managing applicants on NextLevel Hub.
       </p>
       ${ctaButton(`${APP_URL}/recruiter/login`, "Log in to your account")}`,
      FROM_NOREPLY,
      undefined,
      "COMPANY_VERIFICATION"
    );
  } else {
    return sendBranded(
      to,
      "We couldn't verify your company yet",
      "Please upload a clearer copy of your registration document.",
      `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Hi ${firstName},</h1>
       <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
         We reviewed the document you submitted but weren't able to confirm your company from it. Please
         log in and upload a clearer copy of your CAC registration document to try again.
       </p>
       ${ctaButton(`${APP_URL}/recruiter/login`, "Log in to try again")}`,
      FROM_NOREPLY,
      undefined,
      "COMPANY_VERIFICATION"
    );
  }
}

const ADMIN_ROLE_LABELS: Record<string, string> = { STAFF: "Staff", MANAGER: "Manager", MASTER: "Master Admin", WEB_MASTER: "Web Master" };

// Fired from PATCH /api/admin/admins/[id] whenever a Master changes another
// admin's rank — the target admin previously had no way to find out their
// permissions changed except by noticing what they could no longer (or could
// now) do in the panel.
export async function sendAdminRoleChangedEmail(to: string, adminName: string, oldRole: string, newRole: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(adminName?.split(" ")[0] || "there");
  const oldLabel = escapeHtml(ADMIN_ROLE_LABELS[oldRole] || oldRole);
  const newLabel = escapeHtml(ADMIN_ROLE_LABELS[newRole] || newRole);
  return sendBranded(
    to,
    "Your admin permissions have changed",
    `You're now ${ADMIN_ROLE_LABELS[newRole] || newRole} on NextLevel Hub.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Hi ${firstName},</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       Your admin role on NextLevel Hub was changed from <strong>${oldLabel}</strong> to <strong>${newLabel}</strong>.
       This changes what you can see and do in the admin panel. If you weren't expecting this, contact another
       Master Admin right away.
     </p>
     ${ctaButton(`${APP_URL}/admin/login`, "Log in to the admin panel")}`,
    FROM_NOREPLY,
    undefined,
    "ADMIN_ROLE_CHANGED"
  );
}

export async function sendLoginAlertEmail(to: string, reason: "NEW_DEVICE" | "NEW_LOCATION", detail: string) {
  const heading = reason === "NEW_DEVICE" ? "New device added to your account" : "New sign-in location detected";
  // detail is a raw User-Agent header (NEW_DEVICE) or a geo-IP lookup off a
  // spoofable x-forwarded-for header (NEW_LOCATION) — fully attacker-
  // controlled, going into the exact security-alert email meant to warn the
  // real account owner.
  const safeDetail = escapeHtml(detail);
  const body =
    reason === "NEW_DEVICE"
      ? `A new device/browser was just verified and added to your trusted devices.<br/><br/><strong>Device:</strong> ${safeDetail}`
      : `Your account was just signed into from <strong>${safeDetail}</strong> — different from where this device usually signs in.`;

  await sendBranded(
    to,
    heading,
    "A security-relevant sign-in event on your account.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">🔒 ${heading}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">${body}</p>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       If this was you, no action needed. If it wasn't, change your password immediately and log out of all
       devices from your account Settings.
     </p>
     ${ctaButton(`${process.env.NEXTAUTH_URL || "http://localhost:3000"}/app/settings`, "Review account security")}`,
    FROM_NOREPLY,
    undefined,
    "LOGIN_ALERT"
  );
}

export async function sendContactFormConfirmation(to: string, name: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  return sendBranded(
    to,
    "We've received your message",
    "Thanks for reaching out to NextLevel Hub.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Thanks, ${firstName} 👋</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       We've received your message and someone from our team will get back to you soon.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "CONTACT_FORM_CONFIRMATION"
  );
}

/**
 * Distinct from the general Contact Confirmation above — used specifically
 * for support-flavored categories (account issues, bugs, payment problems),
 * where the person is more likely anxious/blocked and benefits from a ticket
 * reference number and clearer expectations than a generic "we got it."
 */
export async function sendSupportTicketReceivedEmail(to: string, name: string, ticketId: string, subject: string) {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  const shortRef = ticketId.slice(0, 8).toUpperCase();
  await sendBranded(
    to,
    `Support ticket received — ${subject}`,
    "Your support request has been logged.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">We've got it, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">
       Your support request <strong>"${escapeHtml(subject)}"</strong> has been logged and someone from our team will follow up soon —
       usually within one business day.
     </p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:0 0 16px;">
       <tr><td style="padding:14px 16px;">
         <p style="font-size:11px;color:#8a8a85;text-transform:uppercase;letter-spacing:0.05em;margin:0 0 2px;">Reference</p>
         <p style="font-size:16px;color:#12203B;font-weight:700;font-family:monospace;margin:0;">${shortRef}</p>
       </td></tr>
     </table>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       Keep this reference handy if you follow up on this issue.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "SUPPORT_TICKET_RECEIVED",
    `support-ticket:${ticketId}`
  );
}

export async function sendCareerApplicationConfirmation(to: string, name: string, roleType: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  return sendBranded(
    to,
    "We've received your application",
    "Thanks for your interest in NextLevel Hub.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Thanks for reaching out, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       We've received your ${escapeHtml(roleType.toLowerCase())} application. We review these personally — if there's a fit,
       we'll be in touch. We genuinely appreciate you thinking of us.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "CAREER_APPLICATION_CONFIRMATION"
  );
}

export async function sendContactReplyEmail(to: string, name: string, originalMessage: string, reply: string) {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  await sendBranded(
    to,
    "Re: your message to NextLevel Hub",
    "We've replied to your message.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Hi ${firstName},</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">Thanks for reaching out. Here's our reply:</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:0 0 20px;">
       <tr><td style="padding:16px;font-size:14px;color:#12203B;">${reply}</td></tr>
     </table>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0 0 4px;">Your original message:</p>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;font-style:italic;">${escapeHtml(originalMessage)}</p>`,
    FROM_SUPPORT,
    undefined,
    "CONTACT_REPLY"
  );
}

export async function sendOpportunityApprovedEmail(to: string, recruiterName: string, title: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(recruiterName?.split(" ")[0] || "there");
  return sendBranded(
    to,
    `Your listing is live — ${title}`,
    "Your job posting has been approved and published.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">You're live, ${firstName} ✓</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       Your listing <strong style="color:#12203B;">${escapeHtml(title)}</strong> has been reviewed and approved — it's now
       visible to candidates on NextLevel Hub.
     </p>
     ${ctaButton(`${process.env.NEXTAUTH_URL || "http://localhost:3000"}/recruiter/listings`, "View my listings")}`,
    FROM_NOREPLY,
    undefined,
    "OPPORTUNITY_APPROVED"
  );
}

export async function sendOpportunityRejectedEmail(to: string, recruiterName: string, title: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(recruiterName?.split(" ")[0] || "there");
  return sendBranded(
    to,
    `An update on your listing — ${title}`,
    "Your submitted listing wasn't approved.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Hi ${firstName},</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       Your submitted listing <strong style="color:#12203B;">${escapeHtml(title)}</strong> wasn't approved for publishing.
       This is often due to missing details or eligibility that doesn't fit our current guidelines — feel free to
       revise and resubmit, or reach out to support if you have questions.
     </p>
     ${ctaButton(`${process.env.NEXTAUTH_URL || "http://localhost:3000"}/recruiter/post-job`, "Post a new listing")}`,
    FROM_NOREPLY,
    undefined,
    "OPPORTUNITY_REJECTED"
  );
}

export async function sendSubscriptionConfirmationEmail(to: string, name: string, planName: string): Promise<{ success: boolean }> {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  return sendBranded(
    to,
    `You're now on ${planName}`,
    "Your subscription is active.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Welcome to ${planName}, ${firstName} 🎉</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0;">
       Your subscription is now active — enjoy unlimited access to AI resume analysis, cover letters, and more.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "SUBSCRIPTION_CONFIRMATION"
  );
}

export async function sendNewsletterConfirmationEmail(to: string, unsubscribeId: string) {
  const appUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const unsubscribeUrl = `${appUrl}/api/newsletter/unsubscribe?id=${unsubscribeId}`;
  await sendBranded(
    to,
    "You're subscribed to NextLevel Hub",
    "Thanks for subscribing.",
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">You're in 🎉</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">
       You'll now hear from us about new scholarships, jobs, grants, and fellowships as they're added.
     </p>
     <p style="font-size:12.5px;color:#8a8a85;line-height:1.6;margin:0;">
       Didn't mean to sign up, or want to stop? <a href="${unsubscribeUrl}" style="color:#8a8a85;">Unsubscribe here</a>.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "NEWSLETTER_CONFIRMATION",
    `newsletter-confirmation:${unsubscribeId}`
  );
}

/** Future — not called anywhere yet until real payments are wired in. Ready to use once that's built. */
export async function sendPaymentReceiptEmail(to: string, name: string, amount: string, description: string, receiptUrl?: string) {
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  await sendBranded(
    to,
    "Your NextLevel Hub receipt",
    `Payment confirmed — ${amount}.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">Thanks, ${firstName}</h1>
     <p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">This confirms your payment:</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7ee;border-radius:10px;margin:0 0 20px;">
       <tr><td style="padding:16px;">
         <p style="font-size:14px;color:#12203B;font-weight:600;margin:0 0 4px;">${escapeHtml(description)}</p>
         <p style="font-size:20px;color:#12203B;font-weight:700;margin:0;">${escapeHtml(amount)}</p>
       </td></tr>
     </table>
     ${receiptUrl ? ctaButton(receiptUrl, "View full receipt") : ""}`,
    FROM_NOREPLY,
    undefined,
    "PAYMENT_RECEIPT"
  );
}

type DigestOpportunity = { id: string; title: string; organization: string; category: string; deadline: Date | null };

export async function sendOpportunityDigestEmail(
  to: string,
  name: string,
  opportunities: DigestOpportunity[],
  frequency: "DAILY" | "WEEKLY" | "INSTANT"
) {
  const appUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const firstName = escapeHtml(name?.split(" ")[0] || "there");
  const isInstant = frequency === "INSTANT";
  const heading = isInstant
    ? `New match: ${opportunities[0]?.title}`
    : `${opportunities.length} new ${opportunities.length === 1 ? "opportunity" : "opportunities"} for you`;

  // o.title/o.organization ultimately reach this template from admin/
  // recruiter submissions AND the AI crawl-extraction pipeline (not always a
  // human typing directly), and this specific email fans out to every
  // subscribed user — the widest blast radius of any template in this file.
  const rows = opportunities
    .map(
      (o) => `
      <tr>
        <td style="padding:14px 0;border-bottom:1px solid #eee;">
          <a href="${appUrl}/opportunities/${o.id}" style="font-size:14px;font-weight:600;color:#12203B;text-decoration:none;">${escapeHtml(o.title)}</a>
          <div style="font-size:12.5px;color:#8a8a85;margin-top:2px;">${escapeHtml(o.organization)} · ${escapeHtml(o.category.replace("_", " "))}${o.deadline ? ` · Deadline ${o.deadline.toLocaleDateString()}` : ""}</div>
        </td>
      </tr>`
    )
    .join("");

  await sendBranded(
    to,
    heading,
    isInstant ? "A new opportunity matching your interests just went live." : `Your ${frequency.toLowerCase()} digest from NextLevel Hub.`,
    `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">${isInstant ? "New match for you 🎯" : `Hi ${firstName}, here's what's new`}</h1>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${rows}</table>
     ${ctaButton(`${appUrl}/opportunities`, "Browse all opportunities")}
     <p style="font-size:12px;color:#8a8a85;margin:20px 0 0;">
       Manage what you're subscribed to, or unsubscribe, from your account Settings.
     </p>`,
    FROM_NOREPLY,
    undefined,
    "OPPORTUNITY_DIGEST"
  );
}

export async function sendAlertEmail(subject: string, bodyHtml: string) {
  const to = NOTIFY_ADMIN;
  await send(to, `[NextLevel Hub Alert] ${subject}`, bodyHtml, FROM_NOREPLY, undefined, "ADMIN_ALERT");
}

/**
 * Every stage a candidate can be emailed about. Exported so the route's
 * validation and this copy map are the same list by construction — a stage
 * added to one and not the other was previously a silent no-send.
 */
export type CandidateNotifiableStage =
  | "SHORTLISTED"
  | "ASSESSMENT"
  | "FINAL_INTERVIEW"
  | "REFERENCE_CHECK"
  | "OFFER"
  | "ACCEPTED"
  | "REJECTED";

/**
 * Sent to a company-referred interview candidate when the hiring company
 * moves them along or turns them down. Strictly opt-in per change — the
 * recruiter ticks a box, because an unexpected automated rejection from a
 * platform the candidate was never told about lands badly, and plenty of
 * companies would rather word that themselves.
 *
 * Carries NO NextLevel Hub branding: the candidate was sourced off-platform
 * and has no account here, so from their side this is correspondence with
 * the company. See wrapCompanyEmailTemplate for the full reasoning and for
 * why sender identification stays accurate.
 *
 * Says nothing about the score, for the same reason
 * sendInterviewCompletedEmail doesn't: the assessment belongs to the
 * company, and an AI sub-score is not a thing to hand someone as the reason
 * they were rejected.
 */
export async function sendCandidateStageUpdateEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  stage: CandidateNotifiableStage,
  replyToEmail: string,
  recruiterMessage?: string | null,
  companyLogoUrl?: string | null
): Promise<{ success: boolean }> {
  // First name only in the greeting — "Dear Ada" reads like a person wrote
  // it; "Dear Ada Lovelace" reads like a mail merge.
  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  // A letter has three rhythms, not one: the greeting sits close to what it
  // introduces, body paragraphs breathe evenly, and the sign-off is set apart.
  // Giving all three the same margin is what made this read as a block of
  // text rather than a letter.
  const greeting = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 18px;">${content}</p>`;
  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;
  const signOff = `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`;

  const COPY = {
    REJECTED: {
      subject: `Your application for ${roleTitle} at ${companyName}`,
      preheader: `A decision on your ${roleTitle} application.`,
      heading: "Thank you for interviewing with us",
      // Standard professional rejection structure: thank, decide, close.
      //
      // Every claim here has to be literally true of THIS process, which is
      // narrower than a normal rejection letter. Nobody at the company spoke
      // to this candidate — the interview was conducted by the AI and the
      // company reviewed the recording and transcript afterwards. So the
      // wording is "reviewing your interview", never "the candidates we
      // spoke with" or "the time you spent speaking with us": claiming a
      // conversation that never happened is exactly the kind of false
      // implication this letter is supposed to avoid, and a candidate who
      // knows they only ever talked to a machine will notice immediately.
      //
      // Also deliberately absent: any promise to "keep your CV on file"
      // (usually untrue) and any named shortcoming the company never cited —
      // a rejection implying a specific fixable flaw is worse than a plain
      // one.
      paragraphs: [
        `Dear ${safeName},`,
        `Thank you for completing the interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}, and for the care you put into your answers.`,
        `We have now reviewed your interview alongside the other applications we received for this role, and we have decided not to take your application further on this occasion.`,
        `This was a competitive process and the decision was not an easy one. We appreciate your interest in ${safeCompany} and the time you gave to the process.`,
        `We wish you every success in your search.`,
      ],
    },
    FINAL_INTERVIEW: {
      subject: `Next steps: final interview for ${roleTitle} at ${companyName}`,
      preheader: `${companyName} would like to invite you to a final interview.`,
      heading: "You're through to the final interview",
      paragraphs: [
        `Dear ${safeName},`,
        `Thank you for completing your interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}.`,
        `We were impressed by your application and would like to invite you to a final interview with our team.`,
        `A member of the hiring team will be in touch shortly to arrange a time that suits you.`,
        `We look forward to speaking with you again.`,
      ],
    },
    OFFER: {
      subject: `An offer for the ${roleTitle} position at ${companyName}`,
      preheader: `${companyName} would like to offer you the ${roleTitle} role.`,
      heading: "We'd like to offer you the role",
      paragraphs: [
        `Dear ${safeName},`,
        `Following your interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position, we are delighted to tell you that ${safeCompany} would like to offer you the role.`,
        `A member of our team will be in touch shortly with the full details, including compensation, start date and next steps.`,
        `Congratulations &mdash; we very much hope you'll join us.`,
      ],
    },
    // Added so the recruiter can notify on ANY move, not just the four
    // decision points. These three are progress updates rather than
    // decisions, so they stay short and promise nothing specific about
    // timing — the recruiter's own note is where any real detail belongs.
    SHORTLISTED: {
      subject: `An update on your application for ${roleTitle} at ${companyName}`,
      preheader: `${companyName} has shortlisted your application.`,
      heading: "You've been shortlisted",
      paragraphs: [
        `Dear ${safeName},`,
        `Thank you for completing the interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}.`,
        `We have reviewed it and shortlisted your application for further consideration.`,
        `We'll be in touch as the process moves on.`,
      ],
    },
    ASSESSMENT: {
      subject: `Next step for ${roleTitle} at ${companyName}`,
      preheader: `${companyName} would like you to complete an assessment.`,
      heading: "The next step is a short assessment",
      paragraphs: [
        `Dear ${safeName},`,
        `Thank you for completing the interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}.`,
        `We'd like you to complete a short assessment as the next step.`,
        `We'll follow up with the details shortly.`,
      ],
    },
    REFERENCE_CHECK: {
      subject: `Reference check for ${roleTitle} at ${companyName}`,
      preheader: `${companyName} is ready to take up your references.`,
      heading: "We're ready to take up your references",
      paragraphs: [
        `Dear ${safeName},`,
        `Good news &mdash; your application for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany} has reached the reference stage.`,
        `We'll be in touch shortly to ask who we may contact. We won't approach anyone without your say-so.`,
      ],
    },
    ACCEPTED: {
      subject: `Welcome to ${companyName}`,
      preheader: `Your offer for ${roleTitle} at ${companyName} is confirmed.`,
      heading: "Welcome to the team",
      paragraphs: [
        `Dear ${safeName},`,
        `We're delighted to confirm your offer for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}.`,
        `Our team will be in touch with your onboarding details and everything you need ahead of your first day.`,
        `Welcome aboard &mdash; we're very glad to have you.`,
      ],
    },
  }[stage];

  // The recruiter's own note sits between the letter and the sign-off, so it
  // reads as one message rather than a template with an appendix.
  const messageBlock = recruiterMessage?.trim()
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
         <tr><td style="border-left:3px solid #D9D6CE;padding:2px 0 2px 16px;">
           <p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0;white-space:pre-wrap;">${escapeHtml(
             recruiterMessage.trim()
           )}</p>
         </td></tr>
       </table>`
    : "";

  const html = wrapCompanyEmailTemplate({
    preheader: COPY.preheader,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">${COPY.heading}</h1>` +
      COPY.paragraphs.map((text, i) => (i === 0 ? greeting(text) : para(text))).join("") +
      messageBlock +
      signOff,
  });

  return send(
    to,
    COPY.subject,
    html,
    // Display name is the company so the candidate recognises the sender in a
    // crowded inbox; the address stays our verified one.
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    `CANDIDATE_STAGE_${stage}`,
    undefined,
    replyToEmail
  );
}

/**
 * One nudge to a candidate who was invited and hasn't finished. Two audiences,
 * one email, different middle paragraph:
 *
 *   `resuming: false` — they never opened it. Pitch the interview.
 *   `resuming: true`  — they started and stopped partway. Don't re-pitch
 *     anything; they know what it is. Tell them their answers are saved and
 *     they can pick up where they left off, because the single reason people
 *     abandon a half-finished interview and never return is assuming they'd
 *     have to start over.
 *
 * Company-branded like the stage letter — the candidate has no account here
 * and is being chased by the company, not by us.
 *
 * Deliberately does not carry the 6-digit code: only its hash is stored, and
 * issuing a fresh one would invalidate the link in the email the candidate
 * already has, which is the exact opposite of the point.
 */
export async function sendInterviewInviteReminderEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  interviewUrl: string,
  expiresAt: Date,
  options: {
    resuming?: boolean;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
    /**
     * Distinguishes THIS reminder from the last one sent to the same
     * candidate — normally the timestamp of the send being attempted.
     *
     * Without it the key below was `interview-reminder:<to>:<expiresAt>`,
     * which is constant for the life of an invite: the first reminder (in
     * practice the automatic sweep) claimed it and every later one collided
     * forever, so the recruiter's manual reminder was permanently dead for
     * any invite the cron had already touched. A nonce still collapses a
     * double-tick of one cron run, which is all the key was ever for.
     */
    reminderNonce?: string | null;
  } = {}
): Promise<EmailSendResult> {
  const { resuming = false, replyToEmail = null, companyLogoUrl = null, reminderNonce = null } = options;
  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);
  const hoursLeft = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / (60 * 60 * 1000)));

  const greeting = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 18px;">${content}</p>`;
  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  const middle = resuming
    ? para(
        `You started the interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany} but didn't get to the end. <strong style="color:#1A1A18;">Your answers so far are saved</strong> &mdash; opening the link again picks up at the next question rather than starting over.`
      )
    : para(
        `We invited you to complete a short interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}, and we noticed you haven't started it yet.`
      );

  // States the deadline plainly rather than manufacturing urgency. The
  // constraint is real — the link stops working — so it needs no exclamation
  // marks, and those are a spam signal besides.
  const timing = resuming
    ? para(`It only takes a few more minutes, and you can finish it on your phone or laptop.`)
    : para(
        `Your link stays active for roughly <strong style="color:#1A1A18;">${hoursLeft} more hours</strong>. It takes about 10&ndash;15 minutes, and you can do it from your phone or laptop whenever suits you.`
      );

  const html = wrapCompanyEmailTemplate({
    preheader: resuming
      ? `Your ${roleTitle} interview is saved — pick up where you left off.`
      : `Your interview link for ${roleTitle} expires in about ${hoursLeft} hours.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">${
        resuming ? "Your interview is waiting where you left it" : "A reminder about your interview"
      }</h1>` +
      greeting(`Dear ${safeName},`) +
      middle +
      timing +
      letterButton(interviewUrl, resuming ? "Finish your interview" : "Start your interview") +
      para(`If the timing doesn't work, reply to this email and we'll send you a fresh link.`) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    resuming
      ? `Finish your interview for ${roleTitle} at ${companyName}`
      : `Reminder: your interview for ${roleTitle} at ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    resuming ? "INTERVIEW_RESUME_REMINDER" : "INTERVIEW_INVITE_REMINDER",
    // One reminder per invite per window is enforced by reminderSentAt (and,
    // for manual sends, MANUAL_REMINDER_COOLDOWN_MS). This key only has to
    // make a double-tick of one cron run harmless, so it is scoped to the
    // individual send via reminderNonce rather than to the invite's expiry.
    `interview-reminder:${to}:${reminderNonce ?? expiresAt.toISOString()}`,
    replyToEmail ?? undefined
  );
}

/**
 * Tells a candidate an assessment is waiting for them.
 *
 * Company-branded like every candidate-facing letter: the candidate has no
 * account here and is corresponding with the employer, not with this
 * platform. See wrapCompanyEmailTemplate.
 *
 * Says plainly that the test is timed and how long it runs, because an email
 * client executes no JavaScript — there is no countdown to look at, so the
 * duration has to be a sentence (describeDuration). It also states that the
 * clock starts when they press the button, which is the one fact a candidate
 * most needs before opening it on a phone on a bus.
 *
 * Copy rule, carried over from the rejection letter fixed in Round 52:
 * nothing in here may claim anyone at the company has spoken with the
 * candidate, because nobody has.
 */
export async function sendAssessmentInviteEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  assessmentUrl: string,
  args: {
    durationSeconds: number;
    dueAt?: Date | null;
    /** What the test covers, in the recruiter's own words. */
    whatItCovers?: string | null;
    /**
     * The sections of the battery, in sitting order, with each one's own
     * allowance. Listed in the email because the candidate is agreeing to
     * sit all of it: "a 60-minute assessment" with no breakdown reads as one
     * long test, and discovering a personality questionnaire halfway through
     * is how somebody abandons a test they would have finished.
     */
    sections?: Array<{ label: string; itemCount: number; durationSeconds: number; scored: boolean }>;
    hasExtraTime?: boolean;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
  }
): Promise<{ success: boolean }> {
  const {
    durationSeconds,
    dueAt = null,
    whatItCovers = null,
    sections = [],
    hasExtraTime = false,
    replyToEmail = null,
    companyLogoUrl = null,
  } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);
  const duration = describeDuration(durationSeconds);

  const greeting = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 18px;">${content}</p>`;
  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  const covers = whatItCovers?.trim() ? para(`It covers ${escapeHtml(whatItCovers.trim())}.`) : "";

  // A plain <ul>, no table layout and no CSS that matters. Email clients
  // mangle anything cleverer, and this has to stay readable in the worst of
  // them — it is the one place the candidate can see what they are agreeing
  // to before they click.
  const sectionList =
    sections.length > 1
      ? `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 10px;">It has ${sections.length} parts, each timed separately:</p>` +
        `<ul style="font-size:15px;color:#2E2E2B;line-height:1.7;margin:0 0 18px;padding-left:22px;">` +
        sections
          .map(
            (section) =>
              `<li style="margin:0 0 6px;"><strong style="color:#1A1A18;">${escapeHtml(
                section.label
              )}</strong> &mdash; ${section.itemCount} questions, ${escapeHtml(
                describeDuration(section.durationSeconds)
              )}${section.scored ? "" : " (not marked)"}</li>`
          )
          .join("") +
        `</ul>`
      : "";

  // Stated as a deadline for STARTING, which is what the code actually
  // enforces — startAttempt gates on dueAt and then grants the full
  // allowance. Telling a candidate "finish by" while enforcing "start by"
  // would be a lie in the direction that costs them time.
  const deadline = dueAt
    ? para(
        `Please start it by <strong style="color:#1A1A18;">${escapeHtml(
          dueAt.toUTCString()
        )}</strong>. Once you begin you get the full ${escapeHtml(
          duration
        )}, even if you start close to that time.`
      )
    : para(
        `There is no deadline to start it &mdash; take it whenever you have a clear ${escapeHtml(duration)}.`
      );

  const accommodation = hasExtraTime
    ? para(
        `Your assessment is set up with the additional time that was arranged for you, which is already included in the ${escapeHtml(
          duration
        )} above.`
      )
    : "";

  const html = wrapCompanyEmailTemplate({
    preheader: `A ${duration} assessment for the ${roleTitle} role.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">The next step for your ${safeRole} application</h1>` +
      greeting(`Dear ${safeName},`) +
      para(
        `Thank you for your interest in the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}. The next step is a short assessment.`
      ) +
      covers +
      para(
        `It takes <strong style="color:#1A1A18;">${escapeHtml(
          duration
        )}</strong> in total and it is timed &mdash; the clock starts when you press the button below, so open it when you have a quiet stretch rather than straight away if now is not a good moment. Your answers save as you go.`
      ) +
      sectionList +
      (sections.length > 1
        ? para(
            `The clock stops between parts, so you can take a breather before starting the next one.`
          )
        : "") +
      accommodation +
      deadline +
      letterButton(assessmentUrl, "Start your assessment") +
      // Set here so the identity screen isn't a surprise, and so somebody
      // reading this in a forwarded copy knows which address to use. The
      // check itself is in src/lib/assessment-identity.ts.
      para(
        `You will be asked to confirm your name and this email address before the test begins &mdash; it is how we make sure the right person sits it. The timer does not start until after that.`
      ) +
      para(
        `If you need an adjustment to take part &mdash; extra time, or anything else &mdash; reply to this email and we will arrange it before you begin.`
      ) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `Your assessment for ${roleTitle} at ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    "ASSESSMENT_INVITE",
    // Keyed on the assessment's own URL, not on the address: a candidate
    // legitimately sits more than one assessment for the same company over
    // time, and keying on the email alone would silently swallow the second.
    `assessment-invite:${assessmentUrl}`,
    replyToEmail ?? undefined
  );
}

/**
 * Asks the candidate to pick a time for their final interview.
 *
 * The times are listed in the email AND on the page, in UTC with the offset
 * spelled out. A bare local time in an email is how this feature gets
 * somebody to miss their interview: the sender's zone, the server's zone and
 * the reader's zone are three different things, and only the reader's matters.
 * The page renders them in the browser's own zone, which is the authoritative
 * rendering — the email's job is just to make the choice look worth making.
 */
export async function sendFinalInterviewInviteEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  bookingUrl: string,
  args: {
    slots: Array<{ startsAt: Date }>;
    durationMins: number;
    format: string;
    interviewerName?: string | null;
    notes?: string | null;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
  }
): Promise<EmailSendResult> {
  const {
    slots,
    durationMins,
    format,
    interviewerName = null,
    notes = null,
    replyToEmail = null,
    companyLogoUrl = null,
  } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  const formatLabel =
    format === "PHONE" ? "a phone call" : format === "IN_PERSON" ? "an in-person meeting" : "a video call";

  const withWhom = interviewerName
    ? ` with <strong style="color:#1A1A18;">${escapeHtml(interviewerName)}</strong>`
    : "";

  // Plain <ul>, no table layout — email clients mangle anything cleverer and
  // this has to stay readable in the worst of them.
  const slotList =
    `<ul style="font-size:15px;color:#2E2E2B;line-height:1.8;margin:0 0 18px;padding-left:22px;">` +
    slots
      .map(
        (slot) =>
          `<li style="margin:0 0 6px;">${escapeHtml(
            slot.startsAt.toUTCString()
          )}</li>`
      )
      .join("") +
    `</ul>`;

  const html = wrapCompanyEmailTemplate({
    preheader: `Pick a time for your ${roleTitle} interview with ${companyName}.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">Pick a time for your ${safeRole} interview</h1>` +
      para(`Dear ${safeName},`) +
      para(
        `Thank you for the interview you completed for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}. We would like to take the next step and speak with you directly.`
      ) +
      para(
        `This will be ${formatLabel}${withWhom}, lasting about <strong style="color:#1A1A18;">${durationMins} minutes</strong>. Choose whichever of these suits you:`
      ) +
      slotList +
      para(
        `The times above are shown in UTC. Open the link below and you will see them in your own timezone before you choose &mdash; please pick from there rather than working the conversion out yourself.`
      ) +
      (notes ? para(escapeHtml(notes)) : "") +
      letterButton(bookingUrl, "Choose your time") +
      para(
        `If none of these work, reply to this email and we will find something that does.`
      ) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `Choose a time: final interview for ${roleTitle} at ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    "FINAL_INTERVIEW_INVITE",
    // Keyed on the booking URL, which is unique per offer — so a recruiter
    // who cancels and offers fresh times can actually reach the candidate
    // again, while a retried send of the SAME offer stays suppressed.
    `final-interview-invite:${bookingUrl}`,
    replyToEmail ?? undefined
  );
}

/**
 * Confirms the time the candidate chose, and carries the link they will use
 * on the day.
 *
 * **That link is the booking page, never a video room URL.** The room does
 * not exist yet — it is created on the first join inside the join window, for
 * the room-cap reason documented in src/lib/final-interview.ts. Emailing a
 * raw room URL would also mean emailing something that breaks the moment the
 * room expires or the time changes, whereas this page can always say what is
 * true right now.
 */
export async function sendFinalInterviewBookedEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  joinPageUrl: string,
  args: {
    scheduledAt: Date;
    durationMins: number;
    format: string;
    interviewerName?: string | null;
    locationNote?: string | null;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
    /**
     * "Google Meet", "Zoom", … when the company brought its own room, null
     * for our built-in one. The label only — never the link itself, which is
     * reusable and so must not sit in an inbox (see src/lib/meeting-link.ts).
     */
    meetingProvider?: string | null;
    /**
     * The company's own meeting link, when they brought one. Included in the
     * email and in the calendar entry — it is a link they own and would have
     * emailed out themselves, so routing the candidate through a page to get
     * it is ceremony. Null for the built-in room, whose URL must NOT go in an
     * inbox: it does not exist until someone asks for it, and it expires.
     */
    meetingUrl?: string | null;
  }
): Promise<EmailSendResult> {
  const {
    scheduledAt,
    durationMins,
    format,
    interviewerName = null,
    locationNote = null,
    replyToEmail = null,
    companyLogoUrl = null,
    meetingProvider = null,
    meetingUrl = null,
  } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  const isVideo = format === "VIDEO";
  // "Nothing to install, no account needed" is a promise about OUR room, and
  // not one we can make about the company's own Meet/Zoom/Teams link. When
  // they brought their own, the provider is named instead and the waiting
  // room is mentioned — the one way an external link behaves worse, and the
  // moment to say so is before the candidate is sitting in one.
  const howItWorks = isVideo
    ? meetingProvider
      ? para(
          `Your interview is on <strong style="color:#1A1A18;">${escapeHtml(meetingProvider)}</strong>. The joining link is below &mdash; add it to your calendar now, and open it at your interview time. You may be held briefly in a waiting room before ${interviewerName ? escapeHtml(interviewerName) : "the interviewer"} lets you in &mdash; that&rsquo;s normal.`
        )
      : para(
          `Open the link below a few minutes before your interview and a <strong style="color:#1A1A18;">Join</strong> button will appear. Nothing to install, and no account needed &mdash; it runs in your browser. The button becomes active 10 minutes before the start time.`
        )
    : para(
        `The details for joining are on the page below, and will also be sent by ${safeCompany} if anything changes.`
      );

  // The appointment has to leave the inbox and land in a calendar, or it
  // depends on the candidate remembering an email from four days ago. The
  // .ics covers Outlook/Apple/everything else; the deep link covers Google,
  // which is the common case and which ignores .ics attachments in Gmail's
  // web client.
  //
  // The event points at the interview PAGE, never at a room URL — the room
  // does not exist yet, and a calendar entry is the longest-lived copy of a
  // link there is, so it must be the one that cannot go stale.
  // When the company brought its own link, the calendar entry points at the
  // MEETING, not at our page. That is the whole value of a calendar entry for
  // a video call: you open the event at the right time and the Join button is
  // already there. The page URL rides along in the description so a candidate
  // who needs to rearrange can still find it.
  const calendarArgs = {
    title: `${roleTitle} interview — ${companyName}`,
    description: meetingUrl
      ? `Your interview with ${companyName}.
Join: ${meetingUrl}
Details and rescheduling: ${joinPageUrl}`
      : `Your interview with ${companyName}. Open this link to join: ${joinPageUrl}`,
    location: meetingUrl ?? joinPageUrl,
    start: scheduledAt,
    durationMinutes: durationMins,
  };
  const icsContent = buildInterviewIcs({
    // Stable per appointment, so re-sending the same confirmation updates the
    // existing calendar entry instead of creating a second one.
    uid: `final-interview-${joinPageUrl.split("/").pop()}-${scheduledAt.getTime()}@nextlevelhub`,
    ...calendarArgs,
  });
  const googleCalendarUrl = buildGoogleCalendarUrl(calendarArgs);

  const html = wrapCompanyEmailTemplate({
    preheader: `Confirmed: ${scheduledAt.toUTCString()}.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">Your interview is confirmed</h1>` +
      para(`Dear ${safeName},`) +
      para(
        `Your final interview for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany} is booked for:`
      ) +
      `<p style="font-size:17px;color:#1A1A18;line-height:1.6;margin:0 0 6px;font-weight:600;">${escapeHtml(
        scheduledAt.toUTCString()
      )}</p>` +
      `<p style="font-size:13px;color:#6B6B66;line-height:1.6;margin:0 0 18px;">Shown in UTC &mdash; the page below shows it in your own timezone.</p>` +
      para(
        `It will last about <strong style="color:#1A1A18;">${durationMins} minutes</strong>${
          interviewerName
            ? `, with <strong style="color:#1A1A18;">${escapeHtml(interviewerName)}</strong>`
            : ""
        }.`
      ) +
      (locationNote ? para(escapeHtml(locationNote)) : "") +
      howItWorks +
      // The meeting link itself is the primary button when there is one, and
      // the address is printed in full underneath it. A candidate joining
      // from a phone pastes it into their meeting app; one on a locked-down
      // work laptop may have the button stripped. The interview page stays
      // available as a secondary link for rescheduling and for the details.
      (meetingUrl
        ? letterButton(meetingUrl, `Join on ${escapeHtml(meetingProvider ?? "video")}`) +
          `<p style="font-size:13px;color:#6B6B66;line-height:1.7;margin:14px 0 0;">Or open this link at your interview time:<br /><a href="${meetingUrl}" style="color:#0f766e;word-break:break-all;">${escapeHtml(meetingUrl)}</a></p>` +
          `<p style="font-size:14px;margin:14px 0 0;"><a href="${joinPageUrl}" style="color:#0f766e;font-weight:600;text-decoration:none;">Interview details and rescheduling</a></p>`
        : letterButton(joinPageUrl, isVideo ? "Your interview page" : "View the details")) +
      `<p style="font-size:14px;margin:14px 0 0;"><a href="${googleCalendarUrl}" style="color:#0f766e;font-weight:600;text-decoration:none;">+ Add to Google Calendar</a> &mdash; or open the attached invite to add it to Outlook, Apple Calendar, or any other calendar app.</p>` +
      para(
        meetingUrl
          ? `Keep this email &mdash; the joining link above is the one to use on the day. If you need to rearrange, reply to this email as early as you can.`
          : `Keep this email &mdash; the same link works on the day. If you need to rearrange, reply to this email as early as you can.`
      ) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `Confirmed: your ${roleTitle} interview with ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    [{ filename: "interview.ics", content: icsContent, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
    "FINAL_INTERVIEW_BOOKED",
    // Keyed on the chosen time as well as the page: if a recruiter cancels
    // and the candidate books again, that is a different appointment and the
    // candidate must be told.
    `final-interview-booked:${joinPageUrl}:${scheduledAt.toISOString()}`,
    replyToEmail ?? undefined
  );
}

/**
 * Tells the interviewer that a candidate booked them.
 *
 * `interviewerEmail` was being collected and stored and never used, which
 * meant the hiring manager doing the interview had no idea it existed — the
 * recruiter had to forward it by hand, which is exactly the email ping-pong
 * this whole feature removes.
 *
 * Plain internal note, not company-branded: this goes to a colleague, not to
 * a candidate, so the letterhead and the "with best regards" framing would be
 * wrong. It is also the one email here that may contain the candidate's own
 * timezone, because an interviewer calling someone at 7pm their time wants to
 * know it is 9:30am for the candidate.
 */
export async function sendInterviewerBookedEmail(
  to: string,
  args: {
    interviewerName?: string | null;
    candidateName: string;
    roleTitle: string;
    scheduledAt: Date;
    durationMins: number;
    format: string;
    candidateTimeZone?: string | null;
    reportUrl: string;
  }
): Promise<EmailSendResult> {
  const {
    interviewerName = null,
    candidateName,
    roleTitle,
    scheduledAt,
    durationMins,
    format,
    candidateTimeZone = null,
    reportUrl,
  } = args;

  const greetingName = interviewerName?.trim().split(/\s+/)[0] || "there";
  const formatLabel =
    format === "PHONE" ? "a phone call" : format === "IN_PERSON" ? "in person" : "a video call";

  // Same calendar treatment as the candidate gets. The interviewer is the
  // person most likely to be double-booked by their own calendar, so this is
  // arguably the more important of the two.
  const calendarArgs = {
    title: `Interview: ${candidateName} — ${roleTitle}`,
    description: `${durationMins}-minute interview with ${candidateName}. Report and join button: ${reportUrl}`,
    location: reportUrl,
    start: scheduledAt,
    durationMinutes: durationMins,
  };
  const icsContent = buildInterviewIcs({
    uid: `final-interview-interviewer-${scheduledAt.getTime()}-${to}@nextlevelhub`,
    ...calendarArgs,
  });
  const googleCalendarUrl = buildGoogleCalendarUrl(calendarArgs);

  const html = wrapEmailTemplate({
    preheader: `${candidateName} booked ${scheduledAt.toUTCString()}.`,
    bodyHtml:
      `<h1 style="font-size:20px;color:#12203B;margin:0 0 12px;">An interview was booked with you</h1>` +
      `<p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 16px;">Hi ${escapeHtml(
        greetingName
      )}, <strong style="color:#12203B;">${escapeHtml(
        candidateName
      )}</strong> has picked a time for their <strong style="color:#12203B;">${escapeHtml(
        roleTitle
      )}</strong> interview.</p>` +
      `<p style="font-size:16px;color:#12203B;line-height:1.6;margin:0 0 4px;font-weight:600;">${escapeHtml(
        scheduledAt.toUTCString()
      )}</p>` +
      `<p style="font-size:13px;color:#6B6B66;line-height:1.6;margin:0 0 16px;">${durationMins} minutes, ${escapeHtml(
        formatLabel
      )}${
        candidateTimeZone
          ? ` &middot; the candidate is in ${escapeHtml(candidateTimeZone)}`
          : ""
      }</p>` +
      `<p style="font-size:14px;color:#4a4a48;line-height:1.6;margin:0 0 20px;">Their AI interview report — transcript, scores and recordings — is on the page below, along with the button that opens the video room on the day.</p>` +
      ctaButton(reportUrl, "Open the candidate's report") +
      `<p style="font-size:13px;margin:14px 0 0;"><a href="${googleCalendarUrl}" style="color:#0f766e;font-weight:600;text-decoration:none;">+ Add to Google Calendar</a> — or open the attached invite for Outlook, Apple Calendar, or any other app.</p>`,
  });

  return send(
    to,
    `Interview booked: ${candidateName} — ${scheduledAt.toUTCString()}`,
    html,
    FROM_NOREPLY,
    [{ filename: "interview.ics", content: icsContent, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
    "FINAL_INTERVIEW_INTERVIEWER",
    // Keyed on the time too: if the interview is rearranged, that is a
    // different appointment and the interviewer has to be told again.
    `final-interview-interviewer:${to}:${scheduledAt.toISOString()}`
  );
}

/**
 * The day-before nudge for a booked final interview.
 *
 * One reminder, not a sequence, matching the contract everywhere else in this
 * app. It exists because the gap between booking and sitting is the dangerous
 * part: somebody books on Tuesday for Friday evening, hears nothing again,
 * and forgets — and a no-show reads to the company as a candidate who
 * couldn't be bothered rather than one who needed reminding. The confirmation
 * carries a calendar invite for the same reason; this is the belt to that
 * braces.
 *
 * Deliberately says nothing new. A reminder that introduces information is a
 * reminder somebody has to read carefully, and this one should be skimmable
 * in four seconds: when, how long, and the link.
 */
export async function sendFinalInterviewReminderEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  joinPageUrl: string,
  args: {
    scheduledAt: Date;
    durationMins: number;
    format: string;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
  }
): Promise<EmailSendResult> {
  const { scheduledAt, durationMins, format, replyToEmail = null, companyLogoUrl = null } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  const html = wrapCompanyEmailTemplate({
    preheader: `A reminder: ${scheduledAt.toUTCString()}.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">A reminder about your interview</h1>` +
      para(`Dear ${safeName},`) +
      para(
        `This is a short reminder of your <strong style="color:#1A1A18;">${safeRole}</strong> interview with ${safeCompany}:`
      ) +
      `<p style="font-size:17px;color:#1A1A18;line-height:1.6;margin:0 0 6px;font-weight:600;">${escapeHtml(
        scheduledAt.toUTCString()
      )}</p>` +
      `<p style="font-size:13px;color:#6B6B66;line-height:1.6;margin:0 0 18px;">Shown in UTC &mdash; the page below shows it in your own timezone. About ${durationMins} minutes.</p>` +
      (format === "VIDEO"
        ? para(
            `The <strong style="color:#1A1A18;">Join</strong> button on the page below becomes active 10 minutes before the start.`
          )
        : "") +
      letterButton(joinPageUrl, "Your interview page") +
      para(`If something has come up, reply to this email and let the team know.`) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `Reminder: your ${roleTitle} interview with ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    "FINAL_INTERVIEW_REMINDER",
    // Keyed on the appointment, so a rearranged interview can be reminded
    // about again while a retried sweep stays suppressed.
    `final-interview-reminder:${joinPageUrl}:${scheduledAt.toISOString()}`,
    replyToEmail ?? undefined
  );
}

/**
 * One nudge for an assessment that was sent and never started.
 *
 * Deliberately never sent to someone who started and ran out of time: that
 * attempt is over and cannot be retaken, so "you have not finished" would be
 * both wrong and cruel. The reminder sweep's filter is what enforces it —
 * this function only writes the letter.
 */
export async function sendAssessmentReminderEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  assessmentUrl: string,
  args: {
    durationSeconds: number;
    dueAt?: Date | null;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
    /** Scopes the idempotency key to this send — see reminderNonce on the interview reminder. */
    reminderNonce?: string | null;
  }
): Promise<EmailSendResult> {
  const {
    durationSeconds,
    dueAt = null,
    replyToEmail = null,
    companyLogoUrl = null,
    reminderNonce = null,
  } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);
  const duration = describeDuration(durationSeconds);

  const greeting = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 18px;">${content}</p>`;
  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  // States the deadline plainly rather than manufacturing urgency — the
  // constraint is real, so it needs no exclamation marks, and those are a
  // spam signal besides. Same reasoning as the interview reminder.
  const timing = dueAt
    ? para(
        `The link stays open until <strong style="color:#1A1A18;">${escapeHtml(
          dueAt.toUTCString()
        )}</strong>, and you get the full ${escapeHtml(duration)} from whenever you begin.`
      )
    : para(`It takes ${escapeHtml(duration)} from whenever you begin.`);

  const html = wrapCompanyEmailTemplate({
    preheader: `Your ${roleTitle} assessment is still open.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">A reminder about your assessment</h1>` +
      greeting(`Dear ${safeName},`) +
      para(
        `We sent you a short assessment for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany} and noticed you have not started it yet.`
      ) +
      timing +
      letterButton(assessmentUrl, "Start your assessment") +
      para(
        `If the timing does not work, or you need an adjustment to take part, just reply to this email.`
      ) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `Reminder: your assessment for ${roleTitle} at ${companyName}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    "ASSESSMENT_REMINDER",
    // Scoped to the individual send, not to the assessment: keyed on the URL
    // alone this allowed exactly one reminder per assessment ever, which is
    // the same defect the interview reminder had.
    `assessment-reminder:${assessmentUrl}:${reminderNonce ?? "initial"}`,
    replyToEmail ?? undefined
  );
}

/**
 * Confirms to a candidate that their assessment arrived.
 *
 * Deliberately says NOTHING about their score, their marks, or how they
 * compared — exactly like the interview completion email. They finished
 * something they were asked to do and deserve to know it landed; the result
 * is the company's to communicate, in the company's own time, and a hint
 * either way here would pre-empt a decision nobody has made yet.
 */
export async function sendAssessmentReceivedEmail(
  to: string,
  candidateName: string,
  companyName: string,
  roleTitle: string,
  args: {
    /** True when the clock ran out rather than them pressing submit. */
    timedOut?: boolean;
    replyToEmail?: string | null;
    companyLogoUrl?: string | null;
  } = {}
): Promise<{ success: boolean }> {
  const { timedOut = false, replyToEmail = null, companyLogoUrl = null } = args;

  const firstName = candidateName?.trim().split(/\s+/)[0] || "there";
  const safeName = escapeHtml(firstName);
  const safeCompany = escapeHtml(companyName);
  const safeRole = escapeHtml(roleTitle);

  const para = (content: string) =>
    `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 16px;">${content}</p>`;

  // A candidate whose time ran out is told their work was still saved and
  // still counts, because the alternative is someone spending the evening
  // assuming it was all discarded. It is also true: finalizeAttempt marks
  // everything that was answered.
  const body = timedOut
    ? para(
        `The time limit was reached before you pressed submit. <strong style="color:#1A1A18;">Everything you had answered was saved and has been sent to us</strong> &mdash; nothing was lost.`
      )
    : para(`Your answers have been received in full.`);

  const html = wrapCompanyEmailTemplate({
    preheader: `We have your ${roleTitle} assessment.`,
    companyName,
    companyLogoUrl,
    replyToEmail,
    bodyHtml:
      `<h1 style="font-size:19px;color:#1A1A18;margin:0 0 22px;font-weight:600;letter-spacing:-0.01em;">We have your assessment</h1>` +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:0 0 18px;">Dear ${safeName},</p>` +
      para(
        `Thank you for completing the assessment for the <strong style="color:#1A1A18;">${safeRole}</strong> position at ${safeCompany}.`
      ) +
      body +
      para(
        `Our team will review it alongside the other applications we received and be in touch about the next step. If anything went wrong while you were taking it, reply to this email and tell us &mdash; we would rather know.`
      ) +
      `<p style="font-size:15px;color:#2E2E2B;line-height:1.75;margin:26px 0 0;">With best regards,<br /><strong style="color:#1A1A18;">The ${safeCompany} Hiring Team</strong></p>`,
  });

  return send(
    to,
    `We have your assessment for ${roleTitle}`,
    html,
    `${sanitizeHeaderValue(companyName)} <${noreplyAddress()}>`,
    undefined,
    "ASSESSMENT_RECEIVED",
    undefined,
    replyToEmail ?? undefined
  );
}
