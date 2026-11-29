import { describe, expect, it } from "vitest";
import { buildHealthReport, heartbeatStatus } from "./health";

describe("heartbeatStatus", () => {
  it("is down before the first heartbeat", () => {
    expect(heartbeatStatus({ lastHeartbeatAt: null }, 60_000, 0)).toBe("down");
  });
  it("is ok within two intervals plus grace", () => {
    expect(heartbeatStatus({ lastHeartbeatAt: 0 }, 60_000, 130_000)).toBe("ok");
  });
  it("is down after missing two intervals", () => {
    expect(heartbeatStatus({ lastHeartbeatAt: 0 }, 60_000, 130_001)).toBe("down");
  });
});

describe("buildHealthReport", () => {
  it("is ok only when every dependency is ok", async () => {
    const base = {
      heartbeat: { lastHeartbeatAt: 1_000 },
      heartbeatIntervalMs: 60_000,
      now: () => 1_000,
    };
    const ok = await buildHealthReport({
      ...base,
      checkMongo: async () => true,
      checkRedis: async () => true,
    });
    expect(ok.status).toBe("ok");
    const down = await buildHealthReport({
      ...base,
      checkMongo: async () => true,
      checkRedis: async () => false,
    });
    expect(down.status).toBe("down");
    expect(down.services.redis).toBe("down");
  });
});
