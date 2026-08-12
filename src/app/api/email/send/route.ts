import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidEmail } from "@/lib/validate-email";
import {
  sendContactFormConfirmation,
  sendCareerApplicationConfirmation,
  sendCompanyVerificationEmail,
  sendOpportunityApprovedEmail,
  sendOpportunityRejectedEmail,
  sendSubscriptionConfirmationEmail,
  sendAdminRoleChangedEmail,
} from "@/lib/email";

/**
 * POST /api/email/send — an internal, admin-only HTTP entry point into this
 * app's own "Resend-like" email service (src/lib/email.ts). NOT the path
 * ~40 existing server-side call sites use — those keep calling the
 * sendXEmail() functions directly, in-process, exactly as before; routing an
 * in-process Next.js server call through its own HTTP layer would just be
 * self-inflicted network overhead. This route exists for genuine
 * out-of-process use: an admin ad-hoc "resend this email" action, or a
 * future client-triggered send — and to give this app a real, callable
 * email API the way the spec asked for.
 *
 * Deliberately does NOT accept arbitrary `to`/`subject`/`html` — that would
 * make this an open relay, exactly what "prevent open-relay behavior" and
 * "prevent unauthorized users from sending arbitrary emails" rule out. It
 * only accepts a whitelisted `emailType` + a typed payload, and dispatches
 * to the matching existing template function — zero duplicated HTML, and
 * every actual send still goes through email.ts's own SES→Resend fallback,
 * idempotency, and EmailLog logging.
 */

type Handler = (to: string, payload: Record<string, unknown>) => Promise<{ success: boolean }>;

// One entry per admin-triggerable email type. Payload shape is validated
// per-handler (not by a generic schema library — the set is small and fixed,
// and this keeps the whitelist itself the single source of truth for what's
// allowed, matching "restrict sender addresses to verified/approved" and
// "prevent unauthorized users from sending arbitrary emails").
const HANDLERS: Record<string, Handler> = {
  CONTACT_FORM_CONFIRMATION: (to, payload) => sendContactFormConfirmation(to, String(payload.name ?? "")),
  CAREER_APPLICATION_CONFIRMATION: (to, payload) => {
    const roleType = String(payload.roleType ?? "");
    if (!roleType) throw new Error("roleType is required");
    return sendCareerApplicationConfirmation(to, String(payload.name ?? ""), roleType);
  },
  COMPANY_VERIFICATION: (to, payload) => sendCompanyVerificationEmail(to, String(payload.name ?? ""), payload.approved === true),
  OPPORTUNITY_APPROVED: (to, payload) => {
    const title = String(payload.title ?? "");
    if (!title) throw new Error("title is required");
    return sendOpportunityApprovedEmail(to, String(payload.name ?? ""), title);
  },
  OPPORTUNITY_REJECTED: (to, payload) => {
    const title = String(payload.title ?? "");
    if (!title) throw new Error("title is required");
    return sendOpportunityRejectedEmail(to, String(payload.name ?? ""), title);
  },
  SUBSCRIPTION_CONFIRMATION: (to, payload) => {
    const planName = String(payload.planName ?? "");
    if (!planName) throw new Error("planName is required");
    return sendSubscriptionConfirmationEmail(to, String(payload.name ?? ""), planName);
  },
  ADMIN_ROLE_CHANGED: (to, payload) => {
    const oldRole = String(payload.oldRole ?? "");
    const newRole = String(payload.newRole ?? "");
    if (!oldRole || !newRole) throw new Error("oldRole and newRole are required");
    return sendAdminRoleChangedEmail(to, String(payload.name ?? ""), oldRole, newRole);
  },
};

export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`email-send:${admin.id}`, 30, 60_000);
  if (!allowed) return NextResponse.json({ error: "Too many send requests — please slow down." }, { status: 429 });

  let body: { emailType?: string; to?: string; payload?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { emailType, to, payload = {} } = body;
  if (!emailType || typeof emailType !== "string" || !(emailType in HANDLERS)) {
    return NextResponse.json({ error: "Unknown or unsupported emailType" }, { status: 400 });
  }
  if (!to || typeof to !== "string" || !isValidEmail(to)) {
    return NextResponse.json({ error: "A valid recipient address is required" }, { status: 400 });
  }

  try {
    // send() never throws on a provider failure (SES/Resend errors are
    // caught internally and logged to EmailLog) — a thrown error here only
    // ever means bad payload validation (see the handlers above). The real
    // send outcome comes back as { success } instead.
    const result = await HANDLERS[emailType](to, payload);
    if (!result.success) {
      return NextResponse.json({ success: false, error: "This email could not be delivered — see the email log for details." }, { status: 502 });
    }
  } catch (err) {
    // Never echo the raw error back — it can carry provider/account detail.
    // Real failure detail lives in EmailLog / server logs only, same
    // boundary src/lib/email.ts itself already enforces.
    console.error(`[api/email/send] "${emailType}" failed:`, err);
    return NextResponse.json({ success: false, error: "Could not send this email — check the request and try again." }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}
