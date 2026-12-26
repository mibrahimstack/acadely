import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Deterministic browser time zone; the app reads it into the acadely_tz cookie.
    timezoneId: "Asia/Karachi",
    locale: "en-US",
    // Motion is CSS-only and ends in the static state, so test that state, not a frame of it.
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /(responsive|live-quality)\.spec\.ts/,
    },
  ],
  // Tests run against a production build, not the dev server.
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    // Not /api/health: it correctly answers 503 when data stores are down, which UI tests don't need.
    url: `http://localhost:${PORT}/`,
    // APP_URL must match the origin the browser uses, or the CSRF origin check (correctly) rejects writes.
    // Tests never call Google, so run without OAuth credentials even if the developer's .env has
    // them: results must not depend on who runs the suite. (Real env values override .env.)
    env: { APP_URL: `http://localhost:${PORT}`, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" },
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
