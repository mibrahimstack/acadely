import { expect, test } from "@playwright/test";

const demoPages = [
  "/demo/dashboard",
  "/demo/assignments",
  "/demo/assignments/a_ml_classifiers",
  "/demo/calendar",
  "/demo/settings",
];

test.describe("demo mode", () => {
  for (const path of demoPages) {
    test(`labels ${path} as sample data`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("status").filter({ hasText: "Demo mode" })).toContainText(
        "sample data",
      );
    });
  }

  test("/demo redirects to the dashboard", async ({ page }) => {
    await page.goto("/demo");
    await expect(page).toHaveURL(/\/demo\/dashboard$/);
  });

  test("unknown assignment ids show not-found and aren't indexable", async ({ page }) => {
    // Streaming has started before the id is checked, so the status stays 200 (documented
    // Next.js behavior with Cache Components); the page must still say "not found" and be noindex.
    await page.goto("/demo/assignments/does-not-exist");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    await expect(page).toHaveTitle(/Assignment not found/);
  });

  test("unknown top-level routes return a real 404", async ({ page }) => {
    const res = await page.goto("/no-such-page");
    expect(res?.status()).toBe(404);
  });
});

test.describe("dashboard", () => {
  test("shows deadlines in the browser's time zone", async ({ page }) => {
    await page.goto("/demo/dashboard");
    await expect(page.getByText("Times shown in Asia/Karachi")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Overdue" })).toBeVisible();
    await expect(page.getByText("Quiz 3: Determinants").first()).toBeVisible();
  });
});

test.describe("assignments list", () => {
  test("filters by search text and keeps filters in the URL", async ({ page }) => {
    await page.goto("/demo/assignments");
    await expect(page.getByText("7 of 9 assignments")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search assignments" }).fill("scheduler");
    await expect(page).toHaveURL(/q=scheduler/);
    await expect(page.getByText("1 of 9 assignments")).toBeVisible();

    await page.reload();
    await expect(page.getByText("1 of 9 assignments")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText("7 of 9 assignments")).toBeVisible();
  });

  test("shows work with no due date without inventing one", async ({ page }) => {
    await page.goto("/demo/assignments?due=none");
    await expect(page.getByRole("heading", { name: "Problem set 5: Eigenvalues" })).toBeVisible();
    await expect(page.getByText("No due date in source")).toBeVisible();
  });
});

test.describe("assignment detail", () => {
  test("highlights the exact quote behind a requirement", async ({ page }) => {
    await page.goto("/demo/assignments/a_wr_essay");
    await page.getByRole("button", { name: /At least five sources/ }).click();
    await expect(page.locator("mark.marker-strong")).toHaveText("Include at least five sources.");
  });

  test("requires the student to resolve conflicting sources", async ({ page }) => {
    await page.goto("/demo/assignments/a_os_scheduler");
    const use = page.getByRole("button", { name: "Use selected value" });
    await expect(use).toBeDisabled();
    await page.getByRole("radio", { name: /Email:/ }).check();
    await use.click();
    await expect(page.getByText(/Using: Email/)).toBeVisible();
    await expect(page.getByText(/Demo mode: this change isn’t saved/)).toBeVisible();
    await expect(use).toBeHidden();
  });

  test("labels optional tasks as suggestions and estimates as estimates", async ({ page }) => {
    await page.goto("/demo/assignments/a_ml_classifiers");
    await page.getByRole("tab", { name: /Task plan/ }).click();
    await expect(page.getByText("Optional suggestion, not from your instructor")).toBeVisible();
    await expect(page.getByText(/AI estimate, not a measurement/)).toBeVisible();
    await page.getByLabel(/Run 5-fold cross-validation/).check();
    await expect(page.getByRole("tab", { name: "Task plan (3/6)" })).toBeVisible();
  });

  test("flags ignored prompt-injection text", async ({ page }) => {
    await page.goto("/demo/assignments/a_wr_reflection");
    await expect(page.getByText("Instructions aimed at AI were found and ignored")).toBeVisible();
  });
});

test.describe("calendar", () => {
  test("switches between month and week views", async ({ page }) => {
    await page.goto("/demo/calendar");
    await expect(page.getByRole("grid")).toBeVisible();
    await page.getByRole("radio", { name: "Week" }).click();
    await expect(page.getByRole("grid")).toBeHidden();
    await expect(page.getByText("No due date in source (1)")).toBeVisible();
    // An assignment without a date must not be labelled as having one.
    const undated = page.getByRole("link", { name: /Problem set 5/ });
    await expect(undated).toContainText("no due date");
    await expect(undated).not.toContainText("date only");
  });
});

test.describe("settings", () => {
  test("changing the time zone re-renders deadlines in that zone", async ({ page }) => {
    await page.goto("/demo/settings");
    await page.getByRole("combobox", { name: "Time zone" }).click();
    await page.getByRole("option", { name: "America/New York" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();

    await page.goto("/demo/dashboard");
    await expect(page.getByText("Times shown in America/New_York")).toBeVisible();
  });

  test("validates the display name", async ({ page }) => {
    await page.goto("/demo/settings");
    const name = page.getByRole("textbox", { name: "Display name" });
    await name.fill("");
    await name.blur();
    await expect(page.getByText("Enter a name")).toBeVisible();
  });

  test("exports the demo data as a JSON download", async ({ page }) => {
    await page.goto("/demo/settings");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export" }).click();
    expect((await download).suggestedFilename()).toBe("acadely-demo-export.json");
  });
});
