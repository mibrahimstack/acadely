import path from "node:path";
import type { NextConfig } from "next";

// Environment: the monorepo keeps one .env at the repository root. The package scripts
// load it with Node's --env-file-if-exists *before* Next starts (see package.json),
// so the variables survive Next's own env reloads in dev.

const repoRoot = path.resolve(import.meta.dirname, "../..");

const dev = process.env.NODE_ENV !== "production";
const https = (process.env.APP_URL ?? "").startsWith("https://");

/**
 * Content-Security-Policy. Scripts are limited to this origin; 'unsafe-inline' is still
 * needed for the inline scripts Next.js and the theme script emit (a nonce would make every
 * page dynamic). Dev adds what hot reload needs. Profile pictures come from Google.
 * See docs/security.md §9.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(https ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Only over HTTPS: browsers ignore it on http, and it must never pin localhost.
  ...(https && !dev
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Self-contained server bundle, only for the Docker image (infrastructure/docker/web.Dockerfile).
  // `next start` doesn't support standalone output, so local builds stay standard.
  ...(process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone" as const, outputFileTracingRoot: repoRoot }
    : {}),
  // Internal workspace packages ship TypeScript source.
  transpilePackages: [
    "@acadely/database",
    "@acadely/ai-client",
    "@acadely/google",
    "@acadely/security",
    "@acadely/queue",
    "@acadely/shared-types",
    "@acadely/validation",
  ],
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
