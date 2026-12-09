import { createServer, type Server } from "node:http";
import { summarizeHealth, type HealthReport, type ServiceStatus } from "@acadely/shared-types";
import type { HeartbeatState } from "./processors/maintenance";

export interface HealthDeps {
  checkMongo: () => Promise<boolean>;
  checkRedis: () => Promise<boolean>;
  heartbeat: HeartbeatState;
  heartbeatIntervalMs: number;
  now?: () => number;
}

/** The heartbeat counts as stale after missing two intervals plus a grace period. */
export function heartbeatStatus(
  state: HeartbeatState,
  intervalMs: number,
  now: number,
): ServiceStatus {
  if (state.lastHeartbeatAt === null) return "down";
  return now - state.lastHeartbeatAt <= intervalMs * 2 + 10_000 ? "ok" : "down";
}

export async function buildHealthReport(deps: HealthDeps): Promise<HealthReport> {
  const [mongo, redis] = await Promise.all([deps.checkMongo(), deps.checkRedis()]);
  const toStatus = (ok: boolean): ServiceStatus => (ok ? "ok" : "down");
  return summarizeHealth({
    mongo: toStatus(mongo),
    redis: toStatus(redis),
    heartbeat: heartbeatStatus(deps.heartbeat, deps.heartbeatIntervalMs, (deps.now ?? Date.now)()),
  });
}

/** Minimal internal HTTP server: GET /health only (for Docker healthchecks). */
export function startHealthServer(port: number, deps: HealthDeps, host = "127.0.0.1"): Server {
  const server = createServer((req, res) => {
    if (req.method !== "GET" || req.url !== "/health") {
      res.writeHead(404).end();
      return;
    }
    buildHealthReport(deps)
      .then((report) => {
        res.writeHead(report.status === "ok" ? 200 : 503, { "content-type": "application/json" });
        res.end(JSON.stringify(report));
      })
      .catch(() => res.writeHead(500).end());
  });
  server.listen(port, host);
  return server;
}
