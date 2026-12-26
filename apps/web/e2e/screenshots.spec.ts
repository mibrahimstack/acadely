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
  await page.goto("/"); // for the site's own typeface
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  await page.evaluate(
    ([family, png]) => {
      document.documentElement.className = document.documentElement.className.replace("dark", "");
      document.body.innerHTML = `
        <div style="position:fixed;inset:0;overflow:hidden;background:#0c2e25;color:#f1f8f4;font-family:${family}">
          <div style="position:absolute;left:60px;top:0;width:520px;height:630px;display:flex;
            flex-direction:column;justify-content:center">
            <div style="font-size:32px;font-weight:700">Acadely</div>
            <div style="font-size:50px;font-weight:800;line-height:1.08;letter-spacing:-.025em;margin:24px 0">
              Every deadline and requirement,
              <span style="background:linear-gradient(#f5e547,#f5e547) no-repeat 0 60%/100% 82%;color:#10231d;white-space:nowrap;padding:0 6px;margin-left:-6px">traced to its source.</span></div>
            <div style="font-size:24px;line-height:1.4;color:#b9cfc5">
              AI academic assistant for Google Classroom. Try the demo with sample data.</div>
          </div>
          <img src="data:image/png;base64,${png}" style="position:absolute;left:630px;top:80px;
            width:860px;max-width:none;border-radius:10px">
        </div>`;
    },
    [font, shot] as const,
  );
  await page.waitForFunction(() => document.images[0]?.complete);
  await page.screenshot({ path: path.resolve("app", "opengraph-image.png") });
});
