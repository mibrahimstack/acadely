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
| ai-engine | `services/ai-engine/tests/` | Public health; service-token rejection (missing/wrong) and acceptance; log redaction; `.env` lookup in both checkout and container layouts |

## Manual verification with Docker (2026-11-30, Docker Desktop 29.9.3 / WSL 2)
- `docker compose up -d`: MongoDB and Redis healthy, Qdrant 1.20.2 answering. Redis `maxmemory-policy` is `noeviction`.
- `npm run db:init`: first run created 21 collections; second run created 0 (idempotent).
- MongoDB integration tests (`MONGODB_INTEGRATION=1`): 3/3 pass. They cover idempotent setup, a document without `userId` rejected by the validator, and a duplicate notification idempotency key rejected.
- Native services (web production build, worker with a 5 s heartbeat, AI engine): web `/api/health` → 200 with all `ok`; worker `/health` → 200 with `heartbeat: ok`. That proves the scheduler → Redis → worker path runs end to end.
- Worker restart: still exactly 1 job scheduler in Redis (no duplicates).
- Redis outage: `docker compose stop redis` gives 503 on both health endpoints with only `redis: down`. After `start`, both return to 200 within 15 s with no service restart and one throttled warning.
- Containers: `docker compose --profile app build` builds `acadely-web` (411 MB), `acadely-worker` (672 MB) and `acadely-ai-engine` (340 MB). With the full stack in containers, web `/api/health` → 200 with all `ok`. Containers run as non-root (`node`, `node`, `acadely`), and the AI engine is not reachable from the host.
- Bugs found and fixed during this run: the web image didn't copy `infrastructure/scripts` (build failed), and the AI engine crashed in the container because its `.env` lookup assumed the repository folder depth (`IndexError`).

## Manual verification without Docker (2026-11-30, earlier the same day)
- AI engine: `GET /v1/health` → 200. `GET /v1/whoami` without a token → 401, with a wrong token → 401, with the configured token → 200.
- Web (production build): `GET /api/health` → **503** `{"mongo":"down","redis":"down","aiEngine":"ok"}`. That is correct, because MongoDB and Redis weren't running. Security headers present; `X-Powered-By` absent.
- Worker without Redis: health server starts and reports 503 (`mongo`, `redis`, `heartbeat` down); connection errors are logged as one throttled structured warning; the process keeps retrying.

**Not yet verified:** the GitHub Actions workflow itself, because the repository has no remote yet.

## Conventions
- Tests never contain real credentials. Placeholder tokens are obviously fake (`ci-placeholder-token-not-a-secret-…`).
- A test that has not been run is reported as *not run*, never as passing.
