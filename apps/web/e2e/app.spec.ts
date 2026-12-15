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
  for (const path of ["/app/dashboard", "/app/courses", "/app/settings", "/app/assistant"]) {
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

test.describe("signed-in assignments (Phase 4)", () => {
  test("lists synced assignments with their real due dates", async ({ page, context }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/assignments");
    await expect(page.getByRole("heading", { name: "Seeded lab report" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Seeded problem set" })).toBeVisible();
    await expect(page.getByText("2 of 2 assignments")).toBeVisible();
  });

  test("detail shows the original instructions, attachments and the change history", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded lab report" }).click();
    // Wait for the navigation itself (navigation timeout), not only the 5 s assertion
    // timeout: on a loaded machine the server render alone took longer than that.
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    await expect(page.getByText("Seeded instructions for Seeded lab report.")).toBeVisible();
    // Real app: no review button until reviews can be saved (Phase 5).
    await expect(page.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
    await page.getByRole("tab", { name: /Change history/ }).click();
    await expect(page.getByText(/Due date changed: .*Jan 10.*→.*Jan 12/)).toBeVisible();
    await expect(page.getByText("First seen in Classroom")).toBeVisible();
    await page.getByRole("tab", { name: /Checks/ }).click();
    await expect(page.getByText("spec.pdf")).toBeVisible();
  });

  test("instructions that exist only in a file ask the student to add that file", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        fileOnly: true,
      }),
    );
    const notice = page.getByRole("alert").filter({ hasText: "no instructions to read yet" });
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    await expect(notice).toContainText("spec.pdf");
    await expect(notice.getByRole("button", { name: "Add a file" })).toBeVisible();
    const url = page.url();
    const pick = notice.getByRole("link", { name: "Add from Google Drive" });
    await expect(pick).toHaveAttribute(
      "href",
      `/api/auth/google/drive?assignment=${url.split("/").pop()}`,
    );

    // Back from Google's picker: the page says what happened, in words, from fixed codes.
    await page.goto(`${url}?drive=done&added=1&noAccess=1`);
    await expect(page.getByText("Added 1 file from Google Drive")).toBeVisible();
    await expect(page.getByText(/Google didn’t let Acadely open 1 file/)).toBeVisible();
    await page.goto(`${url}?drive=cancelled`);
    await expect(page.getByText("No new file was added from Google Drive")).toBeVisible();

    // An assignment with a description has something to read: no notice.
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded lab report" }).click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    await expect(page.getByText("Seeded instructions for Seeded lab report.")).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  test("dashboard says how many assignments aren't analyzed instead of 'nothing to review'", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/dashboard");
    await expect(page.getByText("Of analyzed work; 2 not analyzed yet")).toBeVisible();
    await expect(page.getByText(/2 active assignments haven’t been analyzed yet/)).toBeVisible();
    await expect(page.getByText("Nothing needs review.")).toHaveCount(0);
    // No plans yet: the stat counts real tasks only.
    await expect(page.getByText("0/0")).toBeVisible();
  });

  test("the Drive picker opens only for the student's own assignment", async ({
    page,
    context,
    browser,
  }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    const path = `/api/auth/google/drive?assignment=${page.url().split("/").pop()}`;
    const destination = async (c: typeof context) => {
      const res = await c.request.get(path, { maxRedirects: 0 });
      return res.headers().location ?? "";
    };
    // The owner gets as far as this test server can go (it has no Google client).
    expect(await destination(context)).toMatch(/\/signin\?error=not_configured$/);
    const other = await browser.newContext();
    seeded.push(await seedStudent(other, { connected: true }));
    expect(await destination(other)).toMatch(/\/app\/assignments$/);
    await other.close();
  });

  test("another student's assignment can't be opened", async ({ page, context, browser }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    const res = await page.request.get("/api/assignments");
    const [first] = (await res.json()).items as { id: string }[];
    // A second, unrelated student tries the first student's assignment id.
    const other = await browser.newContext();
    seeded.push(await seedStudent(other, { connected: true }));
    const peek = await other.request.get(`/api/assignments/${first?.id}`);
    expect(peek.status()).toBe(404);
    const otherPage = await other.newPage();
    await otherPage.goto(`/app/assignments/${first?.id}`);
    await expect(otherPage.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await other.close();
  });

  for (const path of ["/app/assignments", "/app/calendar"]) {
    test(`${path} has no WCAG 2.1 A/AA violations`, async ({ page, context }) => {
      seeded.push(
        await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
      );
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

test.describe("signed-in analysis (Phase 5)", () => {
  test("a stored analysis shows only verified requirements, each with its quote", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        analysis: true,
      }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded lab report" }).click();
    const list = page.getByRole("list", { name: "Extracted requirements" });
    await expect(list.getByText("Follow the seeded instructions")).toBeVisible();
    await expect(list.getByText(/“Seeded instructions”: Classroom description/)).toBeVisible();
    // The proposal without a matching quote is never shown as a requirement.
    await expect(page.getByText("Write it in Java")).toHaveCount(0);
    await expect(
      page.getByText(/1 more proposed without a matching quote were dropped/),
    ).toBeVisible();
    // The quoted span is highlighted in the original instructions.
    await expect(page.locator("mark", { hasText: "Seeded instructions" })).toBeVisible();
    await expect(page.getByText("Grading criteria: unknown")).toBeVisible();
    await expect(page.getByRole("button", { name: "Analyze again" })).toBeVisible();
    await page.getByRole("tab", { name: /Checks/ }).click();
    await expect(
      page.getByText(/1 of 2 proposed requirements had no matching quote/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a file" })).toBeVisible();
  });

  test("Analyze queues one run per assignment and shows it waiting", async ({ page, context }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).click();
    await expect(
      page.getByText("Not analyzed. No interpretation is shown without an analysis."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Analyze", exact: true }).click();
    await expect(page.getByRole("button", { name: "Analyzing…" })).toBeDisabled();
    // Asking again while it's queued returns the same run rather than a second one.
    const id = page.url().split("/").pop();
    const csrf = (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const again = await page.request.post(`/api/assignments/${id}/analyze`, {
      headers: { "x-acadely-csrf": csrf, origin: "http://localhost:3100" },
    });
    expect(again.status()).toBe(202);
    expect((await again.json()).created).toBe(false);
    const status = await (await page.request.get(`/api/assignments/${id}/analysis`)).json();
    expect(["queued", "running"]).toContain(status.run.status);
    expect(status.analysis).toBeNull();
  });
});

test.describe("signed-in task plans (Phase 6)", () => {
  const csrfHeaders = async (context: import("@playwright/test").BrowserContext) => ({
    "x-acadely-csrf": (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "",
    origin: "http://localhost:3100",
  });

  test("a stored plan shows tasks traced to requirements, and progress is saved", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        analysis: true,
        plan: "stored",
      }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded lab report" }).click();
    await page.getByRole("tab", { name: /Task plan/ }).click();
    const required = page.getByLabel(/Follow the seeded instructions step by step/);
    await expect(page.getByText("Covers: Follow the seeded instructions")).toBeVisible();
    await expect(page.getByText(/Optional suggestion, not from your instructor/)).toBeVisible();
    // No time estimates: Acadely doesn't guess durations.
    await expect(page.getByText(/estimate/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Plan again" })).toBeVisible();
    await page.getByText("How this plan was made").click();
    await expect(page.getByText(/1 required task traces to verified requirements/)).toBeVisible();

    await required.check();
    await expect(page.getByRole("tab", { name: "Task plan (1/2)" })).toBeVisible();
    await page.reload();
    await page.getByRole("tab", { name: /Task plan/ }).click();
    await expect(page.getByLabel(/Follow the seeded instructions step by step/)).toBeChecked();
  });

  test("replacing a plan with progress waits for the student's approval", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        analysis: true,
        plan: "approval",
      }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded lab report" }).click();
    await page.getByRole("tab", { name: /Task plan/ }).click();
    await expect(page.getByText("Replace your current plan?")).toBeVisible();
    // While the run waits, no second run can start.
    await expect(page.getByRole("button", { name: "Plan again" })).toBeDisabled();
    const id = page.url().split("/").pop();
    const before = await (await page.request.get(`/api/assignments/${id}/plan`)).json();
    const approvalId = before.run.approval.id;

    await page.getByRole("button", { name: "Keep current plan" }).click();
    await expect(page.getByText("Replace your current plan?")).toHaveCount(0);
    const after = await (await page.request.get(`/api/assignments/${id}/plan`)).json();
    expect(after.run.approval.status).toBe("rejected");
    // The current plan and its progress are untouched until the worker resumes the run.
    expect(after.tasks).toHaveLength(2);

    // A different answer to the same request is refused.
    const changed = await page.request.post(`/api/approvals/${approvalId}`, {
      headers: await csrfHeaders(context),
      data: { decision: "approved" },
    });
    expect(changed.status()).toBe(409);
  });

  test("a plan needs a verified analysis first", async ({ page, context }) => {
    seeded.push(
      await seedStudent(context, { connected: true, courses: ["CS 301"], assignments: true }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).click();
    await page.getByRole("tab", { name: /Task plan/ }).click();
    await expect(page.getByRole("button", { name: "Create plan" })).toBeDisabled();
    const id = page.url().split("/").pop();
    const res = await page.request.post(`/api/assignments/${id}/plan`, {
      headers: await csrfHeaders(context),
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.details[0].issue).toBe("analysis_required");
  });

  test("another student's task and approval can't be changed", async ({
    page,
    context,
    browser,
  }) => {
    const owner = await browser.newContext();
    seeded.push(
      await seedStudent(owner, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        analysis: true,
        plan: "approval",
      }),
    );
    const ownerPage = await owner.newPage();
    await ownerPage.goto("/app/assignments");
    await ownerPage.getByRole("link", { name: "Seeded lab report" }).click();
    await ownerPage.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    const id = ownerPage.url().split("/").pop();
    const plan = await (await ownerPage.request.get(`/api/assignments/${id}/plan`)).json();
    await owner.close();

    seeded.push(await seedStudent(context, { connected: true }));
    await page.goto("/app/dashboard");
    const headers = await csrfHeaders(context);
    const task = await page.request.patch(`/api/tasks/${plan.tasks[0].id}`, {
      headers,
      data: { status: "todo" },
    });
    expect(task.status()).toBe(404);
    const approval = await page.request.post(`/api/approvals/${plan.run.approval.id}`, {
      headers,
      data: { decision: "approved" },
    });
    expect(approval.status()).toBe(404);
  });
});

test.describe("signed-in assistant (Phase 7)", () => {
  test("shows a cited answer with its quote and source link, and a refusal", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        conversation: true,
      }),
    );
    await page.goto("/app/assistant");
    await expect(page.getByRole("button", { name: "What does the assignment ask?" })).toBeVisible();
    await expect(page.getByText("It starts with the quoted line.")).toBeVisible();
    const source = page.getByRole("listitem").filter({ has: page.locator("blockquote") });
    await expect(source.locator("blockquote")).toHaveCount(1);
    await source.getByRole("link").click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    await page.goBack();
    await expect(page.getByText("Not in your materials")).toBeVisible();
  });

  test("another student's conversation is 404 and a blank question is rejected", async ({
    page,
    context,
    browser,
  }) => {
    const owner = await seedStudent(context, {
      connected: true,
      courses: ["CS 301"],
      assignments: true,
      conversation: true,
    });
    seeded.push(owner);
    const list = await page.request.get("/api/assistant/conversations");
    const { conversations } = (await list.json()) as { conversations: { id: string }[] };
    const id = conversations[0]?.id ?? "";

    const other = await browser.newContext();
    seeded.push(await seedStudent(other, { connected: true, courses: ["CS 301"] }));
    const res = await other.request.get(`/api/assistant/conversations/${id}/messages`);
    expect(res.status()).toBe(404);
    await other.close();

    const csrf = (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const blank = await page.request.post("/api/assistant/conversations", {
      data: { question: "   " },
      headers: { "x-acadely-csrf": csrf, origin: "http://localhost:3100" },
    });
    expect(blank.status()).toBe(400);
  });
});

test.describe("signed-in notifications (Phase 8)", () => {
  test("lists stored notifications; read state is saved and survives a reload", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        notifications: true,
      }),
    );
    await page.goto("/app/dashboard");
    await page.getByRole("button", { name: "Notifications, 2 unread" }).click();
    await expect(page.getByText("Today's deadlines")).toBeVisible();
    await expect(page.getByText("1 due tomorrow.")).toBeVisible();

    // Opening the reminder goes to its assignment and marks it read.
    const read = page.waitForResponse(
      (r) =>
        /\/api\/notifications\/[a-f0-9]{24}\/read$/.test(r.url()) &&
        r.request().method() === "PATCH",
    );
    await page.getByRole("link", { name: /Reminder: Seeded/ }).click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);
    expect((await read).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();

    await page.getByRole("button", { name: "Notifications, 1 unread" }).click();
    // The bell updates at once; wait for the save itself before reloading.
    const saved = page.waitForResponse(
      (r) => r.url().endsWith("/api/notifications/read-all") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Mark all read" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  });

  test("another student can't read or mark them", async ({ page, context, browser }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        notifications: true,
      }),
    );
    const res = await page.request.get("/api/notifications");
    const { notifications, unread } = (await res.json()) as {
      notifications: { id: string }[];
      unread: number;
    };
    expect(unread).toBe(2);

    const other = await browser.newContext();
    seeded.push(await seedStudent(other, { connected: true }));
    const theirs = await other.request.get("/api/notifications");
    expect(((await theirs.json()) as { notifications: unknown[] }).notifications).toEqual([]);
    const csrf = (await other.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const mark = await other.request.patch(`/api/notifications/${notifications[0]?.id}/read`, {
      headers: { "x-acadely-csrf": csrf, origin: "http://localhost:3100" },
    });
    expect(mark.status()).toBe(404);
    await other.close();

    // Still unread for the owner.
    const after = await page.request.get("/api/notifications?unread=true");
    expect(((await after.json()) as { unread: number }).unread).toBe(2);
  });
});

test.describe("signed-in Gmail deadline conflicts (Phase 9)", () => {
  test("an email/Classroom disagreement must be resolved by the student", async ({
    page,
    context,
  }) => {
    seeded.push(
      await seedStudent(context, {
        connected: true,
        courses: ["CS 301"],
        assignments: true,
        gmail: true,
        conflict: true,
      }),
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).first().click();
    await page.waitForURL(/\/app\/assignments\/[a-f0-9]{24}$/);

    const card = page.getByText("Sources disagree: Due date");
    await expect(card).toBeVisible();
    await expect(page.getByText(/Google Classroom due date: “.*Jan 20, 2030/)).toBeVisible();
    await expect(
      page.getByText(/Email from teacher@example\.edu, received .*: “now due on January 25”/),
    ).toBeVisible();
    // Nothing changes until the student decides.
    const use = page.getByRole("button", { name: "Use selected value" });
    await expect(use).toBeDisabled();

    await page.getByRole("radio", { name: /Fri, Jan 25, 2030/ }).check();
    await use.click();
    await expect(page.getByText("Using: Fri, Jan 25, 2030")).toBeVisible();
    await page.reload();
    await expect(card).toHaveCount(0);
    await expect(page.getByText("Fri, Jan 25 · date only").first()).toBeVisible();
  });

  test("Settings shows the Gmail card; resolving is owner-only", async ({
    page,
    context,
    browser,
  }) => {
    const owner = await seedStudent(context, {
      connected: true,
      courses: ["CS 301"],
      assignments: true,
      gmail: true,
      conflict: true,
    });
    seeded.push(owner);
    await page.goto("/app/settings");
    await expect(page.getByText("School email (Gmail)")).toBeVisible();
    await expect(page.getByLabel("School email domains")).toHaveValue("example.edu");
    await expect(page.getByTestId("gmail-last-scan")).toContainText(
      "1 deadline conflict needs your decision",
    );

    const other = await browser.newContext();
    seeded.push(await seedStudent(other, { connected: true }));
    const otherPage = await other.newPage();
    await otherPage.goto("/app/settings");
    await expect(otherPage.getByRole("link", { name: "Connect Gmail" })).toHaveAttribute(
      "href",
      "/api/auth/google?intent=connect_gmail&returnTo=%2Fapp%2Fsettings",
    );
    await page.goto("/app/assignments");
    await page.getByRole("link", { name: "Seeded problem set" }).first().click();
    const radioId = await page.getByRole("radio").first().getAttribute("id");
    const conflictId = radioId?.replace(/-0$/, "") ?? "";
    expect(conflictId).toMatch(/^[a-f0-9]{24}$/);
    const csrf = (await other.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const attempt = await other.request.post(`/api/conflicts/${conflictId}/resolve`, {
      data: { choice: "email" },
      headers: { "x-acadely-csrf": csrf, origin: "http://localhost:3100" },
    });
    expect(attempt.status()).toBe(404);
    // Turning Gmail on without access granted is refused.
    const enable = await other.request.put("/api/gmail/settings", {
      data: { enabled: true, domains: ["example.edu"] },
      headers: { "x-acadely-csrf": csrf, origin: "http://localhost:3100" },
    });
    expect(enable.status()).toBe(422);
    await other.close();
  });
});
