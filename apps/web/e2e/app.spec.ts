import { expect, test } from "@playwright/test";
import {
  closeSeedConnection,
  removeStudent,
  seedStudent,
  type SeededStudent,
} from "./fixtures/seed";

/**
 * Signed-in app (/app). Needs MongoDB running (docker compose up -d). Students are seeded
 * directly in the database (see fixtures/seed.ts); Google itself is never called.
 */
const seeded: SeededStudent[] = [];
test.afterAll(async () => {
  for (const s of seeded) await removeStudent(s);
  await closeSeedConnection();
});

test.describe("without a session", () => {
  test("app pages redirect to sign-in", async ({ page }) => {
    await page.goto("/app/dashboard");
    await expect(page).toHaveURL(/\/signin$/);
  });

  test("protected APIs answer 401 with the documented error shape", async ({ request }) => {
    for (const path of ["/api/auth/session", "/api/courses", "/api/settings"]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
    }
  });

  test("sign-in explains a missing server configuration instead of failing at Google", async ({
    page,
  }) => {
    const res = await page.request.get("/api/auth/google", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toContain("/signin?error=not_configured");
    await page.goto("/signin?error=not_configured");
    await expect(page.getByText("Google sign-in isn’t set up on this server")).toBeVisible();
  });

  test("sign-in shows a clear message for an expired or replayed link", async ({ page }) => {
    await page.goto("/signin?error=state_invalid");
    await expect(page.getByText("That sign-in link expired or was already used")).toBeVisible();
  });
});

test.describe("signed in", () => {
  test("dashboard greets the student and flags a missing Google connection", async ({
    page,
    context,
  }) => {
    const s = await seedStudent(context);
    seeded.push(s);
    await page.goto("/app/dashboard");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
    // (Next.js also renders a hidden route announcer with role="alert".)
    await expect(
      page.getByRole("alert").filter({ hasText: "Google isn’t connected" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" })).toBeDisabled();
  });

  test("courses page lists synced courses and the granted permissions are shown", async ({
    page,
    context,
  }) => {
    const s = await seedStudent(context, {
      connected: true,
      courses: ["CS 301 · Machine Learning", "MATH 214"],
    });
    seeded.push(s);
    await page.goto("/app/courses");
    await expect(page.getByRole("heading", { name: "CS 301 · Machine Learning" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "MATH 214" })).toBeVisible();

    await page.goto("/app/dashboard");
    const perms = page.getByRole("list", { name: "Classroom permissions" });
    await expect(perms).toContainText("See your courses");
    await expect(perms).toContainText("See course materials (not granted)");
  });

  test("session API never exposes token material", async ({ page, context }) => {
    seeded.push(await seedStudent(context, { connected: true }));
    const res = await page.request.get("/api/auth/session");
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).not.toMatch(/encrypted|refresh|access_token|"ct"/i);
    expect(JSON.parse(body).connection.status).toBe("active");
  });

  test("writes without the CSRF header are rejected", async ({ page, context }) => {
    seeded.push(await seedStudent(context, { connected: true }));
    const res = await page.request.post("/api/courses/sync", {
      headers: { origin: "http://localhost:3100" },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe("FORBIDDEN");
  });

  test("settings save to the account and survive a reload", async ({ page, context }) => {
    seeded.push(await seedStudent(context));
    await page.goto("/app/settings");
    const name = page.getByRole("textbox", { name: "Display name" });
    await name.fill("Renamed Student");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Display name" })).toHaveValue(
      "Renamed Student",
    );
  });

  test("sign out ends the session", async ({ page, context }) => {
    seeded.push(await seedStudent(context));
    await page.goto("/app/dashboard");
    await page.getByRole("button", { name: /Account menu/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/app/dashboard");
    await expect(page).toHaveURL(/\/signin$/);
  });

  test("deleting the account removes it and signs out", async ({ page, context }) => {
    const s = await seedStudent(context);
    // Registered for cleanup too, so a failure before deletion can't leave test data behind.
    seeded.push(s);
    await page.goto("/app/settings");
    await page.getByRole("button", { name: "Delete account" }).click();
    const confirm = page.getByRole("button", { name: "Delete permanently" });
    await expect(confirm).toBeDisabled();
    await page.getByLabel(`Type ${s.email} to confirm`).fill(s.email);
    await confirm.click();
    await expect(page).toHaveURL(/\/$/);
    expect((await page.request.get("/api/auth/session")).status()).toBe(401);
  });
});

test.describe("signed-in accessibility", () => {
  for (const path of ["/app/dashboard", "/app/courses", "/app/settings"]) {
    test(`${path} has no WCAG 2.1 A/AA violations`, async ({ page, context }) => {
      seeded.push(await seedStudent(context, { connected: true, courses: ["CS 301"] }));
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const { default: AxeBuilder } = await import("@axe-core/playwright");
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .exclude("nextjs-portal")
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
    });
  }
});
