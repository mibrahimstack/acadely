import { expect, test } from "@playwright/test";

const pages = [
  "/",
  "/signin",
  "/demo/dashboard",
  "/demo/assignments",
  "/demo/assignments/a_os_scheduler",
  "/demo/calendar",
  "/demo/settings",
];

test.describe("no horizontal overflow", () => {
  for (const path of pages) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    });
  }
});

test("mobile navigation opens the sidebar", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("/demo/dashboard");
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/\/demo\/calendar$/);
});
