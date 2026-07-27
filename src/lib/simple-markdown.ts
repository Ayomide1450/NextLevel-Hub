/**
 * Tiny, dependency-free renderer for just the formatting opportunity
 * descriptions actually need: **bold**, *italic*, and "- " bullet lists.
 * Not a general markdown library — deliberately narrow, so there's no new
 * dependency to install (none was already present, and this environment
 * can't run npm install) and no risk of an unfamiliar library's edge cases.
 *
 * Escapes HTML first — critical, since this renders admin/recruiter-authored
 * text that ends up in every visitor's browser. Without escaping first,
 * someone could paste literal <script> tags into a description field and
 * have them execute for every viewer.
 */
export function renderSimpleMarkdown(text: string): string {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  const lines = escaped.split("\n");
  const html: string[] = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isBullet = trimmed.startsWith("- ");

    if (isBullet && !inList) {
      html.push("<ul>");
      inList = true;
    }
    if (!isBullet && inList) {
      html.push("</ul>");
      inList = false;
    }

    const content = isBullet ? trimmed.slice(2) : trimmed;
    const formatted = content
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(.+?)__/g, "<u>$1</u>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>");

    if (isBullet) {
      html.push(`<li>${formatted}</li>`);
    } else if (trimmed.length > 0) {
      html.push(`<p>${formatted}</p>`);
    }
  }
  if (inList) html.push("</ul>");

  return html.join("\n");
}

/** Flattens markdown formatting into plain text — for previews (meta descriptions, cards) where tags aren't rendered. */
export function stripMarkdownForPreview(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/^- /gm, "").replace(/\n/g, " ").trim();
}
