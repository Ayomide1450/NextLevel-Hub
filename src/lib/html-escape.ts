/**
 * Escapes user-submitted text before it's interpolated into an HTML email
 * template. Every admin-notification email that embeds a name, message, or
 * transcript typed by an unauthenticated visitor needs this — without it,
 * someone can inject arbitrary HTML/links into internal admin mail (a fake
 * urgency banner, a phishing link, spoofed content) just by typing it into a
 * form field.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
