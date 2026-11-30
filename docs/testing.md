# Acadely — Testing

Status: Phase 2. This file grows with each phase. Evaluation datasets and metrics (brief §16) arrive in Phase 5.

## Commands

| Scope | Command | What it runs |
|---|---|---|
| All TypeScript | `npm run check` | Prettier check, ESLint, `tsc` / `next typegen && tsc`, Vitest in every workspace |
| One workspace | `npm test -w @acadely/web` | Vitest for that workspace |
| Web build | `npm run build -w @acadely/web` | Production build (also run in CI) |
| AI engine | see README *Testing* | ruff lint + format check, mypy (strict), pytest |
| Mongo integration | `cd packages/database && MONGODB_INTEGRATION=1 npx vitest run` | Real MongoDB: idempotent setup, validator rejection, unique idempotency index |
| Browser (E2E) | `npm run test:e2e -w @acadely/web` | Playwright against a production build on :3100 (builds first). Desktop Chrome, plus Pixel 7 for responsive checks. Browser time zone pinned to Asia/Karachi. One-time setup: `npx playwright install chromium` in `apps/web`. |

## Current suites

| Suite | File | Covers |
|---|---|---|
| validation | `packages/validation/src/*.test.ts` | Env defaults; env errors never contain values; every error code has a status; Zod details don't echo input |
| database | `packages/database/src/collections.test.ts` | userId required on user-scoped collections; unique names; dedupe indexes for notifications and assignments |
| database (integration) | `packages/database/src/setup.integration.test.ts` | Skipped unless `MONGODB_INTEGRATION=1`. Runs in the CI `integration` job. |
| queue | `packages/queue/src/names.test.ts` | Failed jobs retained (dead letter); retries > 1 |
| worker | `apps/worker/src/*.test.ts` | Health aggregation; heartbeat staleness; log throttling |
| validation (settings) | `packages/validation/src/settings.test.ts` | Invalid time zones, reminder times outside the allowed list, and unimplemented AI providers are rejected |
| web: deadlines | `apps/web/lib/time/*.test.ts` | Exact deadlines converted to the student's zone; **date-only deadlines never shift** (UTC+14 to UTC−11); no invented times; DST; overdue by the minute vs. by calendar day; Monday-start month grids, leap years, month clamping |
| web: assignments | `apps/web/features/assignments/**/*.test.ts` | Submitted/removed work never overdue; no-deadline work sorts last; URL filters round-trip and reject invalid values; evidence highlighting with overlapping spans |
| web: demo data | `apps/web/features/demo/demo-data.test.ts` | Every verified requirement has evidence; quotes sit verbatim at their offsets; date-only deadlines carry no time; tasks reference real requirements; all verification states are covered |
| web: API errors | `apps/web/lib/server/api-error.test.ts` | Documented error shape and statuses |
| E2E: landing & sign-in | `apps/web/e2e/landing.spec.ts` | CTAs lead to sign-in and the demo; FAQ expands; hero visible in server HTML; sign-in lists the exact scopes; Google button disabled with an explanation |
| E2E: demo | `apps/web/e2e/demo.spec.ts` | Demo banner on every demo page; time zone from the browser; search/filter state in the URL survives reload; no-due-date work; evidence highlight; conflict resolution requires a choice; suggestions and estimates labeled; injection warning; calendar views; time-zone change re-renders deadlines; settings validation; JSON export download; not-found handling |
| E2E: accessibility | `apps/web/e2e/accessibility.spec.ts` | axe WCAG 2.1 A/AA on 7 routes × light/dark; skip link |
| E2E: responsive | `apps/web/e2e/responsive.spec.ts` | No horizontal overflow on 7 routes (desktop and Pixel 7); mobile sidebar navigation |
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

## Phase 2 results (2026-11-30, local)
- Unit: 54 TypeScript tests pass (web 34, validation 8, database 5 + 3 integration skipped without Mongo, worker 5, queue 2). Python: 7 pass.
- E2E: **53 passed, 1 skipped** (the mobile-only navigation test in the desktop project, by design). This includes axe with zero WCAG 2.1 A/AA violations on all 7 routes in light and dark mode.
- Visual checks in a real browser at 1024 px and 375 px (dark): no overflow, readable contrast, banner wraps.
- Issues the tests found and fixed: card titles weren't headings; completed calendar items failed contrast (opacity); calendar cell `aria-label` hid content from screen readers; `SidebarInset` overflowed (`min-width: auto`); a nested `<main>`; selects and inputs rendered empty before hydration; `usePathname` blocked prerendering on dynamic routes.

## Phase 3 results (2026-11-30, local; MongoDB and Redis in Docker)
- Unit: security 7, google 17, queue 3, validation 8, plus the existing suites. All pass.
- MongoDB integration (`MONGODB_INTEGRATION=1`): database **23**, web **50** (incl. 18 sign-in flow tests), worker **12** (incl. 7 course-sync tests). All pass.
  - Sign-in flow: success path, replayed state, cross-browser state (login CSRF), wrong nonce, unverified email, consent cancelled, misconfigured client, email reused by another Google account, open-redirect guard, disconnect order, disconnect while Google is down.
  - Course sync: valid token, refresh before expiry, refresh-and-retry on 401, revoked grant → `needs_reauth` and later jobs skipped, school/permission block, retryable outage, no account.
- E2E: **67 passed, 1 skipped** (mobile-only test in the desktop project). New: 15 signed-in tests (sessions seeded directly in MongoDB by `e2e/fixtures/seed.ts`; Google is never called) including CSRF rejection, no token material in `/api/auth/session`, settings persistence, sign-out, deletion, and axe on `/app/*`.
- Found and fixed by tests: callback crash when a different Google account reuses an email; test server origin vs `APP_URL` (CSRF correctly rejected); duplicate sign-in notice; user-menu label not containing its visible initials; destructive button contrast.
- **Real Google (manual, 2026-11-30):** sign-in with a university account succeeded, and the sign-in-triggered sync stored 34 courses (`syncRuns`: succeeded, 1.9 s; `auditLogs`: `auth.signed_in` by student, `sync.courses.completed` by system). Tokens were confirmed encrypted in the database.
  - Bug found: Google returns the coursework scope under its alias `classroom.student-submissions.me.readonly`. Fixed, with a regression test built from Google's exact response.
  - Bug found: an E2E fixture user leaked when the deletion test failed mid-run (it wasn't registered for cleanup). Fixed, and the leftover removed.
- **Not verified:** real-Google revocation (Disconnect) and the CI run of the new jobs.

## Phase 4 results (2026-12-01, local; MongoDB and Redis in Docker)
- Unit: coursework normalization (UTC due dates, date-only, omitted TimeOfDay fields, impossible dates, leap day, ungraded, attachments, submission mapping) and canonical hashing.
- MongoDB integration: database **33** (incl. 10 assignment-sync tests: detection, no false versions, diffs, deadline moves and removals, removal/restore, duplicates, **parallel syncs**, submission status, isolation), web **50**, worker **18** (incl. 11 Classroom-sync tests: full sync, deadline-change audit, partial course failure, no coursework scope, removed course, mid-run outage, token cases; and 2 scheduler tests).
- E2E: **73 passed, 1 skipped**. New: assignments list, detail with change history (seeded v2), the "Awaiting analysis" dashboard, cross-student 404, axe on `/app/assignments` and `/app/calendar`. The test server now runs without Google credentials so results don't depend on the developer's `.env`.
- **Real Classroom (manual):** see docs/google-integration.md §1a. 109 assignments synced; the second sync found 109 unchanged with no new versions.

## Conventions
- Tests never contain real credentials. Placeholder tokens are obviously fake (`ci-placeholder-token-not-a-secret-…`).
- A test that has not been run is reported as *not run*, never as passing.
