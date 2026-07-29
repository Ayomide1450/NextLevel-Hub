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

const BRAND_INK = "#12203B";
const BRAND_GOLD = "#F0A202";
const BRAND_PAPER = "#FAFAF8";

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
                    <div style="width:32px;height:32px;background:linear-gradient(135deg,${BRAND_INK},#1a2d52);border-radius:9px;line-height:32px;text-align:center;color:${BRAND_GOLD};font-size:15px;">✈</div>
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
            <td style="padding-top:24px;text-align:center;color:#8a8a85;font-size:12px;line-height:1.6;">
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
