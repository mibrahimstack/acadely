import { readFileSync } from "node:fs";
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

/** The card shown when a link to the site is shared: the demo dashboard beside the tagline. */
test("link preview image", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 630 });
  const shot = readFileSync(out("dashboard")).toString("base64");
  await page.setContent(`
    <body style="margin:0;width:1200px;height:630px;overflow:hidden;position:relative;color:#fff;
      font-family:'Segoe UI',system-ui,sans-serif;background:linear-gradient(135deg,#4338ca,#7c3aed)">
      <div style="position:absolute;left:64px;top:0;width:470px;height:630px;display:flex;
        flex-direction:column;justify-content:center">
        <div style="font-size:34px;font-weight:600">Acadely</div>
        <div style="font-size:52px;font-weight:700;line-height:1.12;margin:22px 0">
          Every deadline and requirement, traced to its source</div>
        <div style="font-size:25px;line-height:1.4;opacity:.9">
          AI academic assistant for Google Classroom. Try the demo with sample data.</div>
      </div>
      <img src="data:image/png;base64,${shot}" style="position:absolute;left:590px;top:85px;
        width:820px;border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.35)">
    </body>`);
  await page.waitForFunction(() => document.images[0]?.complete);
  await page.screenshot({ path: path.resolve("app", "opengraph-image.png") });
});
