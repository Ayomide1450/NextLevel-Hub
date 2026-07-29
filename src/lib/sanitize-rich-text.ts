import sanitizeHtml from "sanitize-html";

// Used anywhere admin-authored rich text (via RichTextEditor's
// contenteditable output) is later rendered with dangerouslySetInnerHTML —
// a STAFF-rank admin's reply is stored raw today and rendered in front of
// MASTER/WEB_MASTER admins, so a lower-rank account (or one that's been
// compromised) could otherwise inject script that runs in a higher-rank
// admin's browser. Small allowlist matching what the editor's own toolbar
// can actually produce.
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ["b", "strong", "i", "em", "u", "p", "br", "ul", "ol", "li", "a"],
    allowedAttributes: { a: ["href", "target", "rel"] },
    allowedSchemes: ["http", "https", "mailto"],
  });
}
