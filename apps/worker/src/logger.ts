import { pino } from "pino";

/** Fields that must never appear in logs (docs/security.md §8). */
export const redactPaths = [
  "authorization",
  "cookie",
  "*.authorization",
  "*.cookie",
  "*.access_token",
  "*.refresh_token",
  "*.id_token",
  "*.accessToken",
  "*.refreshToken",
  "*.client_secret",
  "*.code",
  "*.token",
];

export function createLogger(level: string, pretty: boolean) {
  return pino({
    level,
    base: { service: "worker" },
    redact: { paths: redactPaths, censor: "[REDACTED]" },
    ...(pretty ? { transport: { target: "pino-pretty", options: { colorize: true } } } : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;
