import { expect, test } from "@playwright/test";

test.describe("landing page", () => {
  test("states the product honestly and links to sign-in and the demo", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("traced to its source");
    await expect(page.getByText("Open source · self-hosted · demo available")).toBeVisible();
    // Claims that once described unbuilt features must not come back.
    const body = page.locator("body");
    for (const stale of [
      "In development",
      "files you share",
      "Drive access only",
      "remote provider",
      "general knowledge",
      "being built next",
    ])
      await expect(body).not.toContainText(stale);
    await expect(page.getByText(/From Google Drive, only the files you choose/)).toBeVisible();

    await expect(page.getByRole("link", { name: "Connect Google Classroom" })).toHaveAttribute(
      "href",
      "/signin",
    );
    await page.getByRole("link", { name: "Explore the demo" }).first().click();
    await expect(page).toHaveURL(/\/demo\/dashboard$/);
  });

  test("FAQ answers expand", async ({ page }) => {
    await page.goto("/#faq");
    const q = page.getByRole("button", { name: "Does Acadely submit assignments for me?" });
    await q.click();
    await expect(page.getByText(/It never submits work/)).toBeVisible();
  });

  test("hero is visible in server HTML (no JS-only fade-in)", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).not.toContain("opacity:0");
  });
});

test.describe("sign-in page", () => {
  test("explains each requested permission and doesn't offer a fake sign-in", async ({ page }) => {
    await page.goto("/signin");
    for (const scope of [
      "classroom.courses.readonly",
      "classroom.coursework.me.readonly",
      "classroom.courseworkmaterials.readonly",
      "classroom.announcements.readonly",
    ]) {
      await expect(page.getByText(scope, { exact: true })).toBeVisible();
    }
    // No OAuth client in the test environment: sign-in must say so rather than fail at Google.
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    await expect(page.getByText("Google sign-in isn’t set up on this server yet")).toBeVisible();
  });
});
