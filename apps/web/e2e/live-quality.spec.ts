import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  closeSeedConnection,
  removeStudent,
  seedStudent,
  type SeededStudent,
} from "./fixtures/seed";

/**
 * Phase 10: accessibility (axe, WCAG 2.1 A/AA, light and dark) and layout (no horizontal
 * overflow, desktop and phone) on the signed-in pages, with a student whose data exercises
 * every panel: an analysis, a plan, a conversation, notifications and an email conflict.
 * Runs in both projects (desktop and mobile).
 */
const seeded: SeededStudent[] = [];
test.afterAll(async () => {
  for (const s of seeded) await removeStudent(s);
  await closeSeedConnection();
});

async function student(page: Page) {
  const s = await seedStudent(page.context(), {
    connected: true,
    courses: ["CS 301", "MATH 214"],
    assignments: true,
    analysis: true,
    plan: "stored",
    conversation: true,
    notifications: true,
    gmail: true,
    conflict: true,
  });
  seeded.push(s);
  return s;
}

/** Signed-in pages; the two assignment pages are found by title. */
async function livePages(page: Page): Promise<string[]> {
  await page.goto("/app/assignments");
  const ids: string[] = [];
  for (const title of ["Seeded lab report", "Seeded problem set"]) {
    const href = await page.getByRole("link", { name: title }).first().getAttribute("href");
    if (href) ids.push(href);
  }
  return [
    "/app/dashboard",
    "/app/assignments",
    ...ids,
    "/app/calendar",
    "/app/assistant",
    "/app/settings",
  ];
}

/** Signed-in pages poll (notifications, sync status), so "network idle" never comes: wait
 * until the streamed content has replaced every loading skeleton instead. */
async function settle(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("#main")).toBeVisible();
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0, { timeout: 15_000 });
}

test.describe.configure({ timeout: 180_000 });

for (const colorScheme of ["light", "dark"] as const) {
  test(`signed-in pages have no WCAG 2.1 A/AA violations (${colorScheme})`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "axe runs on desktop; the phone project checks layout");
    await page.emulateMedia({ colorScheme });
    await student(page);
    const problems: string[] = [];
    for (const path of await livePages(page)) {
      await settle(page, path);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .exclude("nextjs-portal")
        .analyze();
      for (const v of results.violations)
        problems.push(
          `${path} ${v.id}: ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(" ")}`,
        );
    }
    expect(problems).toEqual([]);
  });
}

test("signed-in pages have no horizontal overflow", async ({ page }) => {
  await student(page);
  const wide: string[] = [];
  for (const path of await livePages(page)) {
    await settle(page, path);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    if (scrollWidth > innerWidth) wide.push(`${path}: ${scrollWidth} > ${innerWidth}`);
  }
  expect(wide).toEqual([]);
});
