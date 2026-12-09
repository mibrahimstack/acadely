import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Portfolio screenshots of the demo (sample data only, no real student).
 * Not part of the normal suite: run with
 *   SCREENSHOTS=1 npx playwright test e2e/screenshots.spec.ts --project=desktop
 * Images go to docs/images/.
 */
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to refresh docs/images");

const out = (name: string) => path.resolve("..", "..", "docs", "images", `${name}.png`);
const shots: [string, string][] = [
  ["dashboard", "/demo/dashboard"],
  ["assignments", "/demo/assignments"],
  ["analysis", "/demo/assignments/a_os_scheduler"],
  ["calendar", "/demo/calendar"],
];

for (const [name, url] of shots) {
  test(`screenshot ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(url);
    await expect(page.locator("#main")).toBeVisible();
    await page.waitForLoadState("load");
    await page.screenshot({ path: out(name) });
  });
}

test("screenshot phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo/dashboard");
  await expect(page.locator("#main")).toBeVisible();
  await page.screenshot({ path: out("phone-dashboard") });
});
