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
