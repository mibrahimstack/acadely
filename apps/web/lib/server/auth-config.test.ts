import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "x".repeat(32);

/** Fresh modules per test: serverEnv() caches the first environment it parses. */
async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return (await import("./auth-config")).authConfig();
}

describe("authConfig", () => {
  beforeEach(() => {
    for (const key of [
      "AI_ENGINE_TOKEN",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "TOKEN_ENCRYPTION_KEYS",
    ])
      vi.stubEnv(key, undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is 'not configured' instead of throwing on a server with no environment", async () => {
    expect(await load({})).toEqual({ configured: false, missing: ["AI_ENGINE_TOKEN"] });
  });

  it("names the missing Google variables when the rest is set", async () => {
    expect(await load({ AI_ENGINE_TOKEN: TOKEN })).toEqual({
      configured: false,
      missing: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEYS"],
    });
  });

  it("names an invalid variable without its value", async () => {
    const config = await load({ AI_ENGINE_TOKEN: "too-short" });
    expect(config).toEqual({ configured: false, missing: ["AI_ENGINE_TOKEN"] });
    expect(JSON.stringify(config)).not.toContain("too-short");
  });
});
