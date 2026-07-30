import { test, expect } from "@playwright/test";
import { prisma } from "./helpers";

// Smoke coverage for the custom session-replay/rage-click capture path
// (SessionReplayRecorder.tsx): accept the cookie banner, rage-click a
// harmless spot on the page four times in under 1.5s, and confirm both the
// lightweight RageClickEvent row and the full rrweb SessionReplay upload
// actually land — that's the "merge replay + error tracking" connection
// this feature exists for. Doesn't touch storage cleanup directly; the
// uploaded blob is tiny and already covered by the 30-day retention cron.
test.describe("session replay + rage-click capture", () => {
  test.afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a rage-click triggers both a RageClickEvent row and a linked SessionReplay upload", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Accept" })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Accept" }).click();
    // Consent is applied via a React state update off a custom DOM event
    // (see cookie-consent.ts) — give SessionReplayRecorder's effect a beat
    // to actually call rrweb's record() and attach its listeners before the
    // clicks below fire, or they'd land before capture started.
    await page.waitForTimeout(300);

    const beforeCount = await prisma.rageClickEvent.count();

    const rageClickResponse = page.waitForResponse((res) => res.url().includes("/api/rage-click"));
    const replayResponse = page.waitForResponse((res) => res.url().includes("/api/session-replay"));

    // Dispatched directly on document.body via JS rather than a real
    // coordinate click — SessionReplayRecorder's listener reacts to any
    // MouseEvent reaching window regardless of target, and dispatching
    // guarantees all four hit the exact same element (so describeElement's
    // per-target count actually accumulates) with zero risk of landing on a
    // real link/button in the layout and navigating away mid-sequence.
    await page.evaluate(() => {
      for (let i = 0; i < 4; i++) {
        document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }
    });

    const [rageClickRes, replayRes] = await Promise.all([rageClickResponse, replayResponse]);
    expect(rageClickRes.ok()).toBe(true);
    expect(replayRes.ok()).toBe(true);

    await expect
      .poll(() => prisma.rageClickEvent.count(), { timeout: 10_000 })
      .toBeGreaterThan(beforeCount);

    const rageClickEvent = await prisma.rageClickEvent.findFirst({ orderBy: { createdAt: "desc" } });
    expect(rageClickEvent).not.toBeNull();
    expect(rageClickEvent!.clickCount).toBeGreaterThanOrEqual(4);

    const replay = await prisma.sessionReplay.findFirst({ orderBy: { createdAt: "desc" } });
    expect(replay).not.toBeNull();
    expect(replay!.trigger).toBe("RAGE_CLICK");
    expect(replay!.storagePath).toBeTruthy();

    // Cleanup, guarded — never call deleteMany with a possibly-undefined id
    // (an empty `where` matches and deletes every row in the table).
    if (rageClickEvent) await prisma.rageClickEvent.delete({ where: { id: rageClickEvent.id } });
    if (replay) await prisma.sessionReplay.delete({ where: { id: replay.id } });
  });
});
