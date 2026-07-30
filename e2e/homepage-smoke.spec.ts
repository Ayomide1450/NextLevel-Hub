import { test, expect } from "@playwright/test";

// Regression guard for the blank-homepage incident: a nonce-based CSP was
// shipped without realizing the homepage was being served from a full-page
// cache, so every visitor's browser got a cached page whose embedded script
// nonce could never match the fresh per-request nonce in the CSP header —
// every inline script got blocked, React never hydrated, blank white
// screen. Fixed by forcing dynamic rendering (headers() read in the root
// layout — see src/app/layout.tsx). This spec checks both the symptom (real
// content actually renders, no CSP console errors) and the mechanism (the
// nonce actually changes request-to-request, which is what a future
// accidental revert of the dynamic-rendering fix would break first).
test.describe("homepage renders and hydrates correctly", () => {
  test("real content is visible and no CSP violations are logged", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/");

    // Proves React actually hydrated — a CSP-blocked page would leave this
    // heading (and everything else) never painted, or painted but with zero
    // working client-side interactivity behind it.
    await expect(page.getByRole("heading", { name: /Board your next opportunity/i })).toBeVisible({ timeout: 15_000 });

    const cspViolations = consoleErrors.filter((text) =>
      /content security policy|refused to execute|refused to load/i.test(text)
    );
    expect(cspViolations, `CSP violations logged in console:\n${cspViolations.join("\n")}`).toEqual([]);
  });

  test("the CSP nonce is fresh on every request (page is not statically cached)", async ({ page }) => {
    const res1 = await page.request.get("/");
    const res2 = await page.request.get("/");

    const csp1 = res1.headers()["content-security-policy"] ?? "";
    const csp2 = res2.headers()["content-security-policy"] ?? "";
    const nonce1 = csp1.match(/'nonce-([^']+)'/)?.[1];
    const nonce2 = csp2.match(/'nonce-([^']+)'/)?.[1];

    expect(nonce1, "CSP header should carry a nonce").toBeTruthy();
    expect(nonce2, "CSP header should carry a nonce").toBeTruthy();
    // The real regression signature: identical nonces across two separate
    // requests would mean the page (or the nonce generation itself) is
    // being cached/reused instead of freshly rendered per request.
    expect(nonce1).not.toEqual(nonce2);

    const html1 = await res1.text();
    expect(html1).toContain(`nonce="${nonce1}"`);
  });
});
