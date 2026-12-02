import path from "node:path";
import type { NextConfig } from "next";

// Environment: the monorepo keeps one .env at the repository root. The package scripts
// load it with Node's --env-file-if-exists *before* Next starts (see package.json),
// so the variables survive Next's own env reloads in dev.

const repoRoot = path.resolve(import.meta.dirname, "../..");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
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
