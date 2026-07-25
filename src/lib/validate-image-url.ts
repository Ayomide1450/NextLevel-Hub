/**
 * Catches the exact mistake that caused a real broken image on the site:
 * an admin/recruiter pasting a webpage URL (a stock-photo site's search
 * results page, e.g. ".../free-photo/...htm#fromView=search&...") instead
 * of the actual image file's direct URL. This is a fast, extension-based
 * check — not a network fetch — so it can run synchronously on submit
 * without adding latency. It won't catch every possible bad URL (a
 * genuinely broken but correctly-extensioned link still slips through),
 * but it catches the specific, real failure mode that happened here.
 */
export function looksLikeDirectImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    // Strip query string and fragment — a real image URL sometimes has
    // ?w=1080&q=75-style params after the extension, which is fine; what's
    // NOT fine is a fragment like #fromView=search (a page anchor, not part
    // of a file path) or a path that never had an image extension at all.
    const pathname = parsed.pathname.toLowerCase();
    return /\.(jpe?g|png|gif|webp|avif|svg)$/.test(pathname);
  } catch {
    return false; // not even a parseable URL
  }
}
