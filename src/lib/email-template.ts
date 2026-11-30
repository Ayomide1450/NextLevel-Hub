// Shared branded HTML wrapper for every transactional email. Email clients
// don't reliably support external stylesheets or modern CSS — everything
// here uses inline styles and table-based layout, which is the actual
// email-safe approach (not a stylistic choice, this is what keeps the
// design from breaking across Gmail/Outlook/Apple Mail).
//
// Deliverability note: design alone doesn't prevent spam-folder placement —
// that's mostly about domain reputation, SPF/DKIM/DMARC records (already
// set up via Resend's domain verification), and avoiding spammy trigger
// words. This template avoids ALL CAPS subject lines, excessive exclamation
// points, and includes a plain-text alternative (see sendBrandedEmail),
// since HTML-only emails with no text fallback are themselves a minor spam
// signal to some filters.

import { escapeHtml } from "@/lib/html-escape";
import { SOCIAL_LINKS } from "@/lib/social-links";
import { NOTIFY_CONTACT, NOTIFY_SUPPORT, NOTIFY_CAREERS } from "@/lib/email-addresses";

const BRAND_INK = "#12203B";
const BRAND_GOLD = "#F0A202";
const BRAND_PAPER = "#FAFAF8";

// Letter-badge icons, not hosted logo images — social accounts don't exist
// yet (SOCIAL_LINKS all point at the homepage as a placeholder), so there's
// nothing real to brand these with. This renders identically in every mail
// client with zero external image dependency and no broken-icon risk in the
// meantime; swap to real platform logos once real accounts exist.
function socialBadge(url: string, label: string): string {
  return `<td style="padding:0 4px;">
    <a href="${escapeHtml(url)}" style="display:inline-block;width:28px;height:28px;background:${BRAND_INK};border-radius:50%;text-align:center;line-height:28px;color:${BRAND_GOLD};font-size:12px;font-weight:700;text-decoration:none;font-family:Arial,sans-serif;">${label}</a>
  </td>`;
}

export function wrapEmailTemplate({
  preheader,
  bodyHtml,
}: {
  preheader: string; // short hidden preview text shown next to the subject in inbox lists
  bodyHtml: string; // the actual message content — plain <p>/<a> tags, styled by the wrapper around it
}): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BRAND_PAPER};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_PAPER};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:520px;" cellpadding="0" cellspacing="0">
          <tr>
            <td style="padding-bottom:28px;text-align:center;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
                <tr>
                  <td style="padding-right:9px;vertical-align:middle;">
                    <img src="https://www.nextlevelhub.xyz/logo.png" width="32" height="32" alt="NextLevel Hub" style="display:block;border-radius:9px;">
                  </td>
                  <td style="vertical-align:middle;">
                    <span style="font-weight:700;font-size:18px;color:${BRAND_INK};letter-spacing:-0.01em;">NextLevel Hub</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#ffffff;border-radius:16px;padding:36px 32px;box-shadow:0 4px 24px rgba(18,32,59,0.06);">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding-top:28px;text-align:center;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 16px;">
                <tr>
                  ${socialBadge(SOCIAL_LINKS.x, "X")}
                  ${socialBadge(SOCIAL_LINKS.linkedin, "in")}
                  ${socialBadge(SOCIAL_LINKS.instagram, "IG")}
                  ${socialBadge(SOCIAL_LINKS.facebook, "f")}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="text-align:center;color:#8a8a85;font-size:12px;line-height:1.6;">
              <a href="mailto:${NOTIFY_CONTACT}" style="color:#8a8a85;text-decoration:underline;">Contact</a>
              &nbsp;·&nbsp;
              <a href="mailto:${NOTIFY_SUPPORT}" style="color:#8a8a85;text-decoration:underline;">Support</a>
              &nbsp;·&nbsp;
              <a href="mailto:${NOTIFY_CAREERS}" style="color:#8a8a85;text-decoration:underline;">Careers</a>
            </td>
          </tr>
          <tr>
            <td style="padding-top:10px;text-align:center;color:#8a8a85;font-size:12px;line-height:1.6;">
              NextLevel Hub — helping you find your next scholarship, job, grant, or fellowship.<br />
              You're receiving this because it relates to your NextLevel Hub account activity.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Plain-text fallback, stripped from the same bodyHtml — better deliverability than HTML-only. */
export function toPlainText(bodyHtml: string): string {
  return bodyHtml
    .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function ctaButton(url: string, label: string): string {
  return `<div style="text-align:center;margin:28px 0;">
    <a href="${escapeHtml(url)}" style="display:inline-block;background:${BRAND_GOLD};color:${BRAND_INK};font-weight:600;font-size:14px;text-decoration:none;padding:13px 28px;border-radius:10px;">${escapeHtml(label)}</a>
  </div>`;
}

// --- Company-branded wrapper (no NextLevel Hub branding at all) ---
//
// Used for mail a hiring company sends to a candidate through the platform:
// a rejection, a move to final interview, an offer. The candidate was
// sourced off-platform and has no account here — from their point of view
// they are corresponding with the company, not with us, and NextLevel Hub's
// logo, social badges and "find your next scholarship" footer on a rejection
// letter is both confusing and slightly insulting.
//
// This is the standard white-label behaviour for hiring tools (Greenhouse,
// Lever and Ashby all send under the employer's identity by default), and
// sender identification stays accurate because the company genuinely IS the
// sender — we're the delivery mechanism. The From address still resolves to
// our verified domain; see Profile.companyReplyToEmail for why that can't be
// the company's own without per-tenant DNS verification.
//
// Design intent: a quieter, more formal register than the product template.
// No gold accent (a rejection in brand-marketing yellow reads badly), a
// hairline-ruled header instead of a logo lockup, more generous line height,
// and a letter-like measure. Same inline-style/table constraints as above —
// that's what keeps it intact in Outlook, not a stylistic preference.

const LETTER_INK = "#1A1A18";
const LETTER_MUTED = "#6B6B66";
const LETTER_RULE = "#E4E2DB";
const LETTER_CANVAS = "#F4F2ED";

/** Monogram used when a company hasn't set a logo — never a broken image. */
function companyMonogram(companyName: string): string {
  const initial = escapeHtml((companyName.trim()[0] || "?").toUpperCase());
  return `<td style="vertical-align:middle;padding-right:10px;">
    <div style="width:34px;height:34px;background:${LETTER_INK};border-radius:8px;color:#ffffff;font-size:15px;font-weight:700;line-height:34px;text-align:center;font-family:Arial,sans-serif;">${initial}</div>
  </td>`;
}

export function wrapCompanyEmailTemplate({
  preheader,
  bodyHtml,
  companyName,
  companyLogoUrl,
  replyToEmail,
}: {
  preheader: string;
  bodyHtml: string;
  companyName: string;
  companyLogoUrl?: string | null;
  replyToEmail?: string | null;
}): string {
  const safeCompany = escapeHtml(companyName);
  const logo = companyLogoUrl?.trim()
    ? `<td style="vertical-align:middle;padding-right:10px;">
         <img src="${escapeHtml(companyLogoUrl.trim())}" width="34" height="34" alt="${safeCompany}" style="display:block;border-radius:8px;" />
       </td>`
    : companyMonogram(companyName);

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:${LETTER_CANVAS};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${LETTER_CANVAS};padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;" cellpadding="0" cellspacing="0">
          <tr>
            <td style="background:#ffffff;border:1px solid ${LETTER_RULE};border-radius:14px;overflow:hidden;">

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding:26px 36px 18px;border-bottom:1px solid ${LETTER_RULE};">
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        ${logo}
                        <td style="vertical-align:middle;">
                          <div style="font-weight:600;font-size:16px;color:${LETTER_INK};letter-spacing:-0.01em;">${safeCompany}</div>
                          <div style="font-size:12px;color:${LETTER_MUTED};margin-top:1px;">Hiring team</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:32px 36px 34px;">
                    ${bodyHtml}
                  </td>
                </tr>
              </table>

            </td>
          </tr>
          <tr>
            <td style="padding:18px 36px 0;text-align:center;color:${LETTER_MUTED};font-size:12px;line-height:1.7;">
              Sent by the ${safeCompany} hiring team${
                replyToEmail
                  ? ` &middot; <a href="mailto:${escapeHtml(replyToEmail)}" style="color:${LETTER_MUTED};text-decoration:underline;">${escapeHtml(replyToEmail)}</a>`
                  : ""
              }<br />
              Reply to this email to reach us directly.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** Quiet, letter-appropriate CTA — no brand gold, see the design note above. */
export function letterButton(url: string, label: string): string {
  return `<div style="margin:26px 0;">
    <a href="${escapeHtml(url)}" style="display:inline-block;background:${LETTER_INK};color:#ffffff;font-weight:600;font-size:14px;text-decoration:none;padding:13px 26px;border-radius:9px;">${escapeHtml(label)}</a>
  </div>`;
}
