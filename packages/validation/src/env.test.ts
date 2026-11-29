import { describe, expect, it } from "vitest";
import { EnvValidationError, parseServerEnv } from "./env";

const token = "x".repeat(32);

describe("parseServerEnv", () => {
  it("applies local-development defaults", () => {
    const env = parseServerEnv({ AI_ENGINE_TOKEN: token });
    expect(env.MONGODB_DB).toBe("acadely");
    expect(env.REDIS_URL).toBe("redis://localhost:6379");
  });

  it("reports only variable names, never values", () => {
    const secret = "short-secret";
    try {
      parseServerEnv({ AI_ENGINE_TOKEN: secret, APP_URL: "not a url" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EnvValidationError);
      const err = e as EnvValidationError;
      expect(err.variables.sort()).toEqual(["AI_ENGINE_TOKEN", "APP_URL"]);
      expect(err.message).not.toContain(secret);
    }
  });
});
