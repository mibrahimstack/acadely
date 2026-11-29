# Acadely — Testing

Status: Phase 1. This file grows with each phase. Evaluation datasets and metrics (brief §16) arrive in Phase 5.

## Commands

| Scope | Command | What it runs |
|---|---|---|
| All TypeScript | `npm run check` | Prettier check, ESLint, `tsc` / `next typegen && tsc`, Vitest in every workspace |
| One workspace | `npm test -w @acadely/web` | Vitest for that workspace |
| Web build | `npm run build -w @acadely/web` | Production build (also run in CI) |
| AI engine | see README *Testing* | ruff lint + format check, mypy (strict), pytest |
| Mongo integration | `cd packages/database && MONGODB_INTEGRATION=1 npx vitest run` | Real MongoDB: idempotent setup, validator rejection, unique idempotency index |

## Current suites (Phase 1)

| Suite | File | Covers |
|---|---|---|
| validation | `packages/validation/src/*.test.ts` | Env defaults; env errors never contain values; every error code has a status; Zod details don't echo input |
| database | `packages/database/src/collections.test.ts` | userId required on user-scoped collections; unique names; dedupe indexes for notifications and assignments |
| database (integration) | `packages/database/src/setup.integration.test.ts` | Skipped unless `MONGODB_INTEGRATION=1`. Runs in the CI `integration` job. |
| queue | `packages/queue/src/names.test.ts` | Failed jobs retained (dead letter); retries > 1 |
| worker | `apps/worker/src/*.test.ts` | Health aggregation; heartbeat staleness; log throttling |
| web | `apps/web/**/*.test.ts(x)` | API error format; placeholder page makes no false claims |
| ai-engine | `services/ai-engine/tests/` | Public health; service-token rejection (missing/wrong) and acceptance; log redaction |

## Manual verification performed (2026-11-30, Windows dev machine, no Docker)
- AI engine: `GET /v1/health` → 200. `GET /v1/whoami` without a token → 401, with a wrong token → 401, with the configured token → 200.
- Web (production build): `GET /api/health` → **503** `{"mongo":"down","redis":"down","aiEngine":"ok"}`. That is correct, because MongoDB and Redis weren't running. Security headers present; `X-Powered-By` absent.
- Worker without Redis: health server starts and reports 503 (`mongo`, `redis`, `heartbeat` down); connection errors are logged as one throttled structured warning; the process keeps retrying.

**Not yet verified:** any check that needs Docker. That covers all services `ok`, the heartbeat path end to end, `npm run db:init`, the integration tests and the Docker image builds.

## Conventions
- Tests never contain real credentials. Placeholder tokens are obviously fake (`ci-placeholder-token-not-a-secret-…`).
- A test that has not been run is reported as *not run*, never as passing.
