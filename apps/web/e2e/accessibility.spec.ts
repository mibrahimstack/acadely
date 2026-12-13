import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pages = [
  "/",
  "/signin",
  "/demo/dashboard",
  "/demo/assignments",
  "/demo/assignments/a_wr_essay",
  "/demo/calendar",
  "/demo/settings",
];

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`accessibility (${colorScheme})`, () => {
    test.use({ colorScheme });
    for (const path of pages) {
      test(`${path} has no WCAG 2.1 A/AA violations`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .exclude("nextjs-portal") // Next.js dev/build indicator, not part of the app
          .analyze();
        const summary = results.violations.map(
          (v) => `${v.id}: ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(" ")}`,
        );
        expect(summary).toEqual([]);
      });
    }
  });
}

test("keyboard users can skip to content", async ({ page }) => {
  await page.goto("/demo/dashboard");
  // Let hydration finish first; a re-render mid-keypress can drop focus (seen on Linux CI).
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  // What matters to keyboard and screen-reader users: focus moves to the main content.
  await expect(page.locator("#main")).toBeFocused();
  await expect(page).toHaveURL(/#main$/);
});

test("the time-zone refresh on a first visit keeps the skip link's #main", async ({ page }) => {
  test.slow();
  // Slow the CPU so the refresh lands after the keypress, as on a loaded machine (where this
  // was first seen): router.refresh() used to rewrite the URL without the hash.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.goto("/demo/dashboard");
  await expect(page.getByText("(detecting your time zone…)")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.getByRole("link", { name: "Skip to content" }).press("Enter");
  await expect(page).toHaveURL(/#main$/);
  // The refreshed page has committed once the zone is known.
  await expect(page.getByText("(detecting your time zone…)")).toHaveCount(0, { timeout: 30_000 });
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator("#main")).toBeFocused();
});
