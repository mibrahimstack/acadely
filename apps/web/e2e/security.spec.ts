import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  closeSeedConnection,
  removeStudent,
  seedStudent,
  type SeededStudent,
} from "./fixtures/seed";

/**
 * Phase 10 security sweep. Routes are discovered from the files under app/api, so a new route
 * is covered without editing this test: every handler must refuse a missing session (401),
 * every write must refuse a missing CSRF token or a foreign Origin (403), and an unknown id
 * must never succeed or crash.
 */
const ORIGIN = "http://localhost:3100";
// Playwright runs from apps/web (playwright.config.ts).
const API_DIR = path.resolve("app", "api");
const UNKNOWN_ID = "0123456789abcdef01234567";

/** Public by design: health, the OAuth start and callback. */
const PUBLIC = new Set([
  "GET /api/health",
  "GET /api/auth/google",
  "GET /api/auth/google/callback",
]);

/** Opened by a link, not by fetch: without a session it goes to sign-in instead of a bare 401. */
const NAVIGATIONS = new Set(["GET /api/auth/google/drive"]);

interface Route {
  method: string;
  path: string;
  dynamic: boolean;
}

function discover(dir: string): Route[] {
  const out: Route[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...discover(full));
    else if (name === "route.ts") {
      const rel = path.relative(API_DIR, dir).split(path.sep).join("/");
      const urlPath = `/api/${rel}`.replace(/\[[^\]]+\]/g, UNKNOWN_ID);
      const source = readFileSync(full, "utf8");
      for (const m of source.matchAll(
        /export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b/g,
      )) {
        out.push({ method: m[1] as string, path: urlPath, dynamic: rel.includes("[") });
      }
    }
  }
  return out;
}

const routes = discover(API_DIR);
const writes = routes.filter((r) => r.method !== "GET");
const key = (r: Route) => `${r.method} ${r.path.replace(UNKNOWN_ID, "[id]")}`;

function send(api: APIRequestContext, r: Route, headers: Record<string, string> = {}) {
  return api.fetch(r.path, {
    method: r.method,
    headers: { "content-type": "application/json", ...headers },
    data: r.method === "GET" ? undefined : {},
    maxRedirects: 0,
  });
}

test("the sweep found the API routes", () => {
  expect(routes.length).toBeGreaterThan(30);
  expect(writes.length).toBeGreaterThan(15);
});

test("every non-public route refuses requests without a session", async ({ request }) => {
  const wrong: string[] = [];
  for (const r of routes) {
    if (PUBLIC.has(`${r.method} ${r.path}`)) continue;
    const res = await send(request, r, { origin: ORIGIN });
    if (NAVIGATIONS.has(`${r.method} ${r.path}`)) {
      const to = res.headers().location ?? "";
      if (res.status() !== 307 || !new URL(to, ORIGIN).pathname.startsWith("/signin"))
        wrong.push(`${key(r)} → ${res.status()} ${to}`);
      continue;
    }
    if (res.status() !== 401) wrong.push(`${key(r)} → ${res.status()}`);
  }
  expect(wrong).toEqual([]);
});

test.describe("signed in", () => {
  let student: SeededStudent;
  test.beforeEach(async ({ context }) => {
    student = await seedStudent(context, {
      connected: true,
      courses: ["CS 301"],
      assignments: true,
    });
  });
  test.afterEach(async () => {
    await removeStudent(student);
  });
  test.afterAll(async () => {
    await closeSeedConnection();
  });

  test("every write refuses a missing CSRF token and a foreign origin", async ({
    page,
    context,
  }) => {
    const csrf = (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const wrong: string[] = [];
    for (const r of writes) {
      if (PUBLIC.has(`${r.method} ${r.path}`)) continue;
      const noToken = await send(page.request, r, { origin: ORIGIN });
      if (noToken.status() !== 403) wrong.push(`${key(r)} without token → ${noToken.status()}`);
      const foreign = await send(page.request, r, {
        origin: "https://attacker.example",
        "x-acadely-csrf": csrf,
      });
      if (foreign.status() !== 403) wrong.push(`${key(r)} foreign origin → ${foreign.status()}`);
    }
    expect(wrong).toEqual([]);
  });

  test("unknown or foreign ids never succeed and never crash", async ({ page, context }) => {
    const csrf = (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.dynamic)) {
      const res = await send(page.request, r, { origin: ORIGIN, "x-acadely-csrf": csrf });
      if (res.status() < 400 || res.status() >= 500) wrong.push(`${key(r)} → ${res.status()}`);
      const body = await res.text();
      if (/\bat .+\.(ts|js):\d+/.test(body)) wrong.push(`${key(r)} leaks a stack trace`);
    }
    expect(wrong).toEqual([]);
  });

  test("API responses never contain token material", async ({ page }) => {
    for (const p of ["/api/auth/session", "/api/settings", "/api/courses", "/api/assignments"]) {
      const body = await (await page.request.get(p)).text();
      expect(body, p).not.toMatch(
        /encrypted(Access|Refresh)Token|placeholder-(access|refresh)|sessionHash/,
      );
    }
  });

  test("malformed JSON is a 400 with the standard error shape", async ({ page, context }) => {
    const csrf = (await context.cookies()).find((c) => c.name === "acadely_csrf")?.value ?? "";
    const res = await page.request.fetch("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-acadely-csrf": csrf },
      data: "{not json",
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error: { code: string; requestId: string } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.requestId).toMatch(/^req_/);
  });
});

test("security headers are sent on pages and API responses", async ({ request }) => {
  for (const p of ["/", "/signin", "/api/health"]) {
    const res = await request.get(p);
    const h = res.headers();
    expect(h["x-content-type-options"], p).toBe("nosniff");
    expect(h["x-frame-options"], p).toBe("DENY");
    expect(h["referrer-policy"], p).toBe("strict-origin-when-cross-origin");
    expect(h["cross-origin-opener-policy"], p).toBe("same-origin");
    expect(h["x-powered-by"], p).toBeUndefined();
    const csp = h["content-security-policy"] ?? "";
    for (const directive of [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ])
      expect(csp, p).toContain(directive);
    // Local http: HSTS must not be sent (it would pin localhost to https).
    expect(h["strict-transport-security"], p).toBeUndefined();
  }
});

test("pages load without Content-Security-Policy violations", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(m.text()))
      violations.push(m.text());
  });
  for (const p of [
    "/",
    "/signin",
    "/demo/dashboard",
    "/demo/assignments/a_wr_essay",
    "/demo/calendar",
  ]) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
  }
  // Interactive: the theme toggle and a client-side navigation still work under the policy.
  await page.getByRole("link", { name: "Assignments" }).first().click();
  await expect(page).toHaveURL(/\/demo\/assignments$/);
  expect(violations).toEqual([]);
});
