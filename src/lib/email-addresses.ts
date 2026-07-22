// Central configuration for every address the app sends to or from.
// Everything here is env-var driven with sensible defaults matching the
// real domain addresses — nothing below should ever be hardcoded elsewhere
// in the app. Change an address by changing Vercel's env vars only, never
// by editing code.

/** Sender address for automated/transactional mail (verification, password reset, welcome, alerts). Never expects a reply. */
export const FROM_NOREPLY = process.env.EMAIL_FROM_NOREPLY || "NextLevel Hub <noreply@nextlevelhub.xyz>";

/** Sender address for anything expecting a real human reply (contact-form replies, support responses). */
export const FROM_SUPPORT = process.env.EMAIL_FROM_SUPPORT || "NextLevel Hub Support <support@nextlevelhub.xyz>";

/** Where the general Contact page / "first point of contact" / customer-support form submissions notify. */
export const NOTIFY_SUPPORT = process.env.NOTIFY_EMAIL_SUPPORT || "support@nextlevelhub.xyz";

/** Where partnership/sponsorship/media/investor business inquiries notify. */
export const NOTIFY_CONTACT = process.env.NOTIFY_EMAIL_CONTACT || "contact@nextlevelhub.xyz";

/** Where career/internship/volunteer applications notify. */
export const NOTIFY_CAREERS = process.env.NOTIFY_EMAIL_CAREERS || "careers@nextlevelhub.xyz";

/**
 * Internal-only — security alerts, server/Vercel/domain notifications.
 * NEVER reference this in any frontend-facing component or public page.
 * Falls back to the legacy ALERT_EMAIL var if the new one isn't set yet, so
 * nothing silently stops working during the transition.
 */
export const NOTIFY_ADMIN = process.env.NOTIFY_EMAIL_ADMIN || process.env.ALERT_EMAIL || "admin@nextlevelhub.xyz";
