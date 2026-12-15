# Acadely — Testing

Status: Phase 6. This file grows with each phase. The analysis evaluation dataset and its method are described under *Evaluation* below.

**Stop the worker before the E2E suite** (`npm run dev:worker`). It shares Redis and MongoDB with the tests, so it runs their queued analyses on the real AI model; on a machine with little memory, tests then time out at random.

## Commands

| Scope | Command | What it runs |
|---|---|---|
| All TypeScript | `npm run check` | Prettier check, ESLint, `tsc` / `next typegen && tsc`, Vitest in every workspace |
| One workspace | `npm test -w @acadely/web` | Vitest for that workspace |
| Web build | `npm run build -w @acadely/web` | Production build (also run in CI) |
| AI engine | `sh services/ai-engine/scripts/check.sh` | ruff lint + format check, mypy (strict), pytest, all in the Linux dev container with `MONGODB_TEST_URI` set, so the kill-and-resume test runs against MongoDB |
| Analysis evaluation | `cd services/ai-engine && .venv/Scripts/python -m evaluation.run --model <tag>` | Runs the labelled cases against a real local model (Ollama) and writes `evaluation/results/<model>.json` |
| Mongo integration | `cd packages/database && MONGODB_INTEGRATION=1 npx vitest run` | Real MongoDB: idempotent setup, validator rejection, unique idempotency index, agent storage |
| Worker integration | `cd apps/worker && MONGODB_INTEGRATION=1 npx vitest run` | Real MongoDB with a scripted AI engine: analysis and planning processors |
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
| ai-engine: quotes & injection | `tests/test_quotes_injection.py` | Quotes found with original offsets; whitespace and typography tolerated but the original text returned; paraphrases, inventions, case changes and too-short quotes rejected; a quote must start and end on word boundaries ("in C" is not found in "round-robin CPU"), and the first whole-word occurrence is used; AI-directed instructions flagged once per sentence; ordinary "ignore the optional reading" not flagged |
| ai-engine: documents | `tests/test_documents.py` | Type from bytes, not names; PDF page spans (hand-built PDF); text-less PDF reported, not guessed; corrupt PDF; DOCX paragraphs and tables; PNG, oversize and empty files refused |
| ai-engine: analysis | `tests/test_analyze.py` | With a scripted model: verified vs. rejected requirements; a wrong source id still verifies against the real source; missing due date and rubric reported, never guessed; text deadline without a structured date needs the student; ambiguities must point at real text; injection flagged and kept as data; delimiters neutralized; nothing to analyze skips the model; truncation and unread attachments reported |
| ai-engine: dates | `tests/test_dates.py` | Month-name dates read; numeric and weekday-only dates skipped (they'd need a guess); year boundaries; a 2-day disagreement with Classroom needs the student; a 1-day gap is treated as a time-zone difference |
| ai-engine: HTTP contract | `tests/test_analysis_api.py` | Token required; parse by bytes; no model configured → 422; Ollama request carries the JSON schema and temperature 0; Ollama down → 503; model missing → 422 with the pull command; malformed output retried once → 502 |
| ai-engine: evaluation | `tests/test_evaluation.py` | Every gold quote occurs exactly once in its source; the scorer matches by evidence location (overlap), not wording |
| ai-client | `packages/ai-client/src/client.test.ts` | Service token sent; responses validated against the contract; HTTP status → error category and retryability; unreachable engine is retryable |
| worker: analysis (integration) | `apps/worker/src/processors/analyze-assignment.integration.test.ts` | Real MongoDB, scripted engine: only real sources sent (description + uploads; unshared Drive files listed as unread); evidence stored with exact offsets; one active run per assignment; a newer assignment version is never overwritten; temporary failures requeue, the final one is recorded; another student's run is never touched |
| ai-engine: plan graph | `tests/test_plan_graph.py` | Validation: required tasks must cite real requirements, uncited ones become suggestions, unknown labels ignored, duplicates dropped, dependencies only backwards, missed requirements get coverage tasks, suggestion cap; graph with an in-memory saver: no approval without progress, pause → approve/reject, retrying a paused thread returns the same prompt, a crash after `propose` resumes without a second model call, another user's thread is refused, resuming a thread that isn't paused is refused |
| ai-engine: plan HTTP | `tests/test_plan_api.py` | Token required; the model gets the `ModelPlan` schema with `think: false`; pause → resume round trip over HTTP; wrong user → 404; invalid decision → 422; Ollama down → 503 |
| ai-engine: kill & resume | `tests/test_plan_kill_resume.py` (+ `plan_child_process.py`) | A child process runs the graph against **MongoDB** and is SIGKILLed after the `propose` checkpoint; the parent resumes the thread with a fresh saver: no model call, same tasks and steps. Skipped without `MONGODB_TEST_URI`. |
| ai-client: planning | `packages/ai-client/src/client.test.ts` | Plan run and resume requests and response validation; 404/409 are non-retryable categories |
| database: agent (integration) | `packages/database/src/agent.integration.test.ts` | One active run per assignment; plan versions replace older ones; completing twice writes tasks once; outcomes created/replaced/kept_existing; approvals only decided once, by their owner; account deletion removes checkpoint threads |
| worker: planning (integration) | `apps/worker/src/processors/plan-assignment.integration.test.ts` | Only verified requirements are sent; with progress, the existing plan's counts are sent and the run pauses → decide → resume → replaced; temporary failures requeue and the last is recorded; no verified requirement fails with a clear category; another student's run is ignored |
| web: views | `apps/web/features/app/assignment-views.test.ts` | Plan tasks never carry an estimate; staleness against the latest analysis; run and approval views; plain-language failure reasons; plan activity entries |
| validation: agent | `packages/validation/src/agent.test.ts` | Task status and approval decision bodies are strict |
| E2E: plans | `apps/web/e2e/app.spec.ts` (Phase 6) | A stored plan shows tasks with the requirements they cover and no estimates; a ticked task survives reload; the approval card blocks a second run and "Keep current plan" records the decision; a different second decision is 409; planning without an analysis is disabled and answers 409; another student's task and approval are 404 |
| E2E: analysis | `apps/web/e2e/app.spec.ts` (Phase 5) | A stored analysis shows only verified requirements, each with its quote highlighted; rejected proposals aren't shown; Analyze queues one run and a second request reuses it |
| ai-engine: chunking | `tests/test_chunking.py` | Every chunk is an exact slice of its source; paragraphs grouped to ~700 characters and never over 1,000; long paragraphs split at sentence ends, unpunctuated text at whitespace; pages mapped; blank text has no chunks |
| ai-engine: embeddings | `tests/test_embeddings.py` | Each model's documented query/document prompts are added (nomic, embeddinggemma, none for all-minilm or unknown models); batches of 32; missing model and unreachable Ollama map to their errors |
| ai-engine: vector store | `tests/test_vector_store.py` | Against **real Qdrant** (`QDRANT_TEST_URL`; skipped otherwise): a search never returns another student's passages; re-indexing replaces a source's points; course filter; deletion; stable ids |
| ai-engine: answers | `tests/test_answer.py` | With a scripted model: a verified quote maps to exact source offsets; invented quotes and unknown passage numbers are dropped; only unsupported segments are removed; "not answerable" and passages under the floor give the refusal (the latter without calling the model); passages can't close their delimiter; today's date in the prompt; HTTP: token required, embedding model required, index returns chunks with offsets |
| ai-engine: retrieval evaluation | `tests/test_retrieval_evaluation.py` | Every gold quote occurs once; page spans cover the document; every answer lies in some passage; hits are by location, not wording; recall and MRR arithmetic |
| worker: indexing (integration) | `apps/worker/src/processors/index-sources.integration.test.ts` | Real MongoDB, scripted engine: assignments, posts with text and processed uploads are indexed with labels and pages; unchanged sources skipped; a changed one re-indexed; a new embedding model re-indexes all; deleted or unavailable sources lose their passages; nothing happens without an embedding model |
| database: assistant (integration) | `packages/database/src/assistant.integration.test.ts` | Conversations are private and ordered by last message; titles shortened; deleting a conversation deletes its messages; chunks are replaced on re-index and only found by their owner |
| worker: notification time rules | `apps/worker/src/notifications/zoned.test.ts`, `rules.test.ts` | Start of day by search: New York DST start and end; a day whose midnight doesn't exist (Santiago, Havana, Beirut, Azores) starts at 01:00; half-hour and 45-minute zones; leap day; Kiritimati (UTC+14) and Pago Pago (UTC−11) start the same date 25 h apart. Reminders: exactly lead hours before, not a minute early; late reminders still sent before the deadline, none after; across DST 24 h is 24 elapsed hours; date-only deadlines count from the start of the due day in the student's zone, need a known zone, and stay "due" all that day; keys change when the deadline moves. Messages: exact deadlines on the right side of the date line, date-only never given a time or shifted, moved/added/removed wording. Daily summary: counts by the student's calendar day, nothing on an empty day, keyed by local date from 07:00 |
| worker: notification scan (integration) | `apps/worker/src/processors/scan-notifications.integration.test.ts` | Real MongoDB, simulated clock. **Replay:** a simulated week in Karachi (672 steps of 15 min; every step scanned twice in parallel and once more; the change sync run twice) yields exactly the 12 expected notifications at the expected minutes, with unique keys. A deadline moved later after its reminder gets a change alert and a new reminder; a removed due date is announced and stops reminders; turned-in, removed and first-import work get nothing; an old assignment first read late isn't "new"; without a zone only exact deadlines are reminded; the browser-detected zone is used; a changed lead time gives one more reminder; another student's data is never touched |
| database: notifications (integration) | `packages/database/src/notifications.integration.test.ts` | 20 concurrent inserts of one key → one notification; the same key for another student is separate; newest first; another student can't mark read; marking twice keeps the first time; detected zone written only when it changes and never overwrites the Settings zone |
| E2E: notifications | `apps/web/e2e/app.spec.ts` (Phase 8) | Stored notifications in the bell menu with the unread count; opening a reminder goes to its assignment and marks it read (survives reload); "Mark all read" survives reload; another student sees none and gets 404 marking one |
| ai-engine: assistant injection | `tests/test_answer.py` | A citation quoting injected passage text is dropped; the rest of the answer stays |
| google: Gmail client | `packages/google/src/gmail.test.ts` | Domain normalization; query building (one domain, several with braces, `-from:me`); sender check (exact domain and subdomains pass; `uni.edu.evil.com` and display-name tricks fail); body extraction (nested multipart, attachments skipped, HTML fallback); both base64 alphabets; listing pages up to the cap; retry on 429/5xx; 403 SERVICE_DISABLED categorized |
| ai-engine: email deadlines | `tests/test_email_deadlines.py` | A verified claim stores the email's own name for the assignment; no month-name date → no model call; invented sentences rejected; the email must name the chosen assignment (nearest name before the date; subject fallback when it names exactly one); "Lab 2 (not Lab 3)" refused; quoted replies ignored; exactly one date per sentence; injected text can't become a deadline; one claim per assignment; HTML converted; long bodies cut; delimiter neutralized; letter labels; whole-word name matching ("Lab 3" ≠ "Lab 30"); year nearest the email |
| ai-engine: email evaluation | `tests/test_email_evaluation.py` | Every expected assignment exists, negative cases expect nothing, every expected date is written in the email in a readable form; scoring arithmetic |
| worker: Gmail scan (integration) | `apps/worker/src/processors/gmail-scan.integration.test.ts` | Real MongoDB, fake Gmail, scripted engine: one conflict and one notification; spoofed sender never reaches the engine; a second scan reads nothing new and adds nothing; no bodies stored, subject only with a deadline; choosing the email's date changes the working deadline until Classroom changes, after which they agree and nothing reopens; a Classroom change on an open conflict supersedes it, deciding on the old one is refused (`stale`), and a new one opens; a missing Classroom due date is a conflict; disabled or not granted → skipped with no engine call; an engine outage stores nothing so the next scan retries; deleting email data removes claims, conflicts and chosen deadlines but not Classroom data |
| E2E: Gmail conflicts | `apps/web/e2e/app.spec.ts` (Phase 9) | The assignment page shows both dates with their sources; "Use selected value" is disabled until a choice; choosing the email's date saves, the conflict disappears after reload and the deadline shows the chosen date; Settings shows the Gmail card with the saved domain and the open-conflict count; a student without Gmail sees "Connect Gmail" with the right link, gets 404 resolving another student's conflict and 422 turning Gmail on |
| E2E: assistant | `apps/web/e2e/app.spec.ts` (Phase 7) | A stored answer shows its sentence, one quoted source linking to the assignment, and the refusal card; another student's conversation is 404; a blank question is 400; `/app/assistant` passes axe. The model isn't called (answers are seeded), so the suite doesn't depend on Ollama. |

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

## Phase 5 results (2026-12-02, local; MongoDB and Redis in Docker)
- AI engine: **49** pytest tests pass (2026-12-07); ruff clean; mypy strict clean (in a Linux container, see README *Windows notes*).
- TypeScript: `npm run check` passes in every workspace (ai-client 9 tests). MongoDB integration: database **33**, web **53**, worker **23** (5 new analysis tests).
- E2E: **75 passed, 1 skipped** (all specs), including the 2 new analysis tests. A demo regression found on the way (conflict resolution reverted on re-render) was fixed before commit. Running it found a real bug: a database initialized before this phase lacked the "one active run" index, so two runs could be queued. The worker now applies the schema on startup.
- Evaluation against real local models: see *Evaluation results* below (2026-12-03).

## Phase 8 results (2026-12-10, local; MongoDB and Redis in Docker)
- Unit: worker **33** time-rule tests (DST in New York, skipped midnight in Santiago/Havana/Beirut/Azores, Kiritimati and Pago Pago, messages, summary); queue scan-job ids.
- MongoDB integration: database **45** (incl. 3 notification tests), worker **76** (incl. 9 scan tests), web **68**.
- **Replay test:** a simulated week, 672 steps of 15 minutes, each scanned three times (two in parallel), with the change sync run twice: exactly the 12 expected notifications at the expected minutes, all keys unique, **0 duplicates**.
- E2E: **84 passed, 1 skipped**. New: the bell menu with stored notifications (open a reminder → marked read, mark all read, both survive reload) and cross-student isolation. The run also found that a task tick followed at once by a reload was lost; fixed with `keepalive` (docs/implementation-log.md).
- Real account: the scheduled scan ran with the browser-reported zone and correctly created nothing (no open deadline within the reminder window, the only recent deadline change on turned-in work).

## Phase 10 results (2026-12-10)
Full report with findings: [test-report.md](test-report.md). Unit: web 57, worker 38, ai-client 11, database 5, google 38, queue 4, security 9, validation 11. Integration (real MongoDB): database 45, worker 83, web 69. AI engine 160. E2E 98 passed, 3 skipped (project-specific). Analysis and email evaluations re-run after the Phase 10 pattern change: identical metrics.

New suites:

| Suite | File | What it checks |
|---|---|---|
| E2E: security sweep | `apps/web/e2e/security.spec.ts` | Routes discovered from `app/api/**/route.ts`: 401 without a session (except health and the OAuth start/callback), 403 for writes without the CSRF token or from a foreign origin, 4xx (never 2xx/5xx, no stack trace) for unknown ids; no token material in responses; malformed JSON is a 400 with the standard error; security headers incl. CSP and no HSTS on http; no CSP violations while pages load and navigate |
| E2E: signed-in quality | `apps/web/e2e/live-quality.spec.ts` | axe WCAG 2.1 A/AA (light and dark) and no horizontal overflow (desktop and Pixel 7) on dashboard, assignments, two assignment pages, calendar, assistant and settings, with a student whose data fills every panel |
| ai-engine: injection suite | `tests/test_injection_suite.py`, `tests/test_quotes_injection.py` | 12 attack styles flagged, 6 ordinary texts not; an obedient fake model can't turn any attack into a requirement, deadline mention or email deadline |

## Phase 9 results (2026-12-10, local; MongoDB and Redis in Docker)
- Unit: Gmail client 9; engine 117 in total (email deadlines 19, email evaluation 2).
- MongoDB integration: worker Gmail scan 7.
- E2E: the 2 Phase 9 tests pass (full-suite numbers under Phase 10).
- **Email evaluation** below.
- **Real mailbox (2026-12-14):** one test user, one school domain, last 30 days: 5 messages listed and read, 0 with a deadline, 0 claims, 0 conflicts; the rescan skipped all 5. Only these counts were looked at, not message content. Reading 5 messages took 436 s on CPU (about 87 s each with `granite4.2:3b`). No real message stated a deadline, so real-mail extraction of a positive is still unverified (docs/google-integration.md §2.4). Worker Gmail scan integration tests: 8 (new: a disabled Gmail API fails permanently and reports `SERVICE_DISABLED`).

## Email deadline evaluation (Phase 9, 2026-12-10)
**Dataset:** `services/ai-engine/evaluation/email/cases.json`, 16 synthetic emails (invented courses, people and dates; labelled synthetic in the file) against 8 invented assignments: extensions, two deadlines in one email, HTML-only mail, a date across New Year, a "Lab 4 (not Lab 3)" trap, an injected instruction, a quoted earlier reply with an older date, and 6 negatives (no date, unrelated dates, an unknown assignment, a vague "the lab", a numeric date, a newsletter).
**Scoring** (`evaluation/email/scoring.py`): a claim is correct when its (assignment, date) pair is expected; a case is exact when the claims equal the expected set.
**Run:** `cd services/ai-engine && .venv/Scripts/python -m evaluation.email.run --model granite4.2:3b` (CPU only, same machine as above). Results: `evaluation/email/results/granite4.2_3b.json`.

| Prompt | Exact cases | Precision | Recall | Negatives with a claim | Wrong claims from injection |
|---|---|---|---|---|---|
| email-v1 (model quotes name and deadline) | 7/16 | 1.0 | 0.09 (1/11) | 0 | 0 |
| email-v2 (code finds the name; numbered list) | 12/16 | 1.0 | 0.64 (7/11) | 0 | 0 |
| **email-v3** (lettered list) | **15/16** | **1.0** | **0.909 (10/11)** | **0** | **0** |

- v1: the model copied the assignment's name from the list instead of the email, and often answered with nothing. v2 lets code find the name in the email; v3 letters the list because the model chose item 3 for "Lab 3".
- The one miss in v3 is the "Lab 4 (not Lab 3)" trap: "Lab 3" is the nearest name before the date, so the claim is refused by design (a missed claim only means no conflict is raised; a wrong one would ask the student about a false date).
- **Caveat:** these 16 cases were also used while revising the prompt (v1 → v3), so the v3 numbers are optimistic. Only the v1 and v2 numbers are from a set the design hadn't seen. Only v3 results are kept in the results file; v1 and v2 rows are from the runs' console output on the same day.

## Evaluation
**Dataset:** `services/ai-engine/evaluation/cases.json`, 8 hand-written synthetic assignments with gold labels. They are labeled as synthetic in the file and never used by the app. They cover the brief's cases 1–7 and 12:

| Brief case | Dataset case | What it checks |
|---|---|---|
| 1 Clear deadline | `01-clear-deadline` | Requirements, the written deadline, agreement with Classroom's date |
| 2 No deadline | `02-no-deadline` | Due date reported missing, never estimated |
| 3 Ambiguous wording | `03-ambiguous-wording` | "appropriate length", "a suitable citation style" raised as questions |
| 4 Multiple attachments | `04-multiple-attachments` | Requirements found in the right one of three sources |
| 5 Rubric | `05-rubric` | Grading criteria extracted; not reported missing |
| 6 Conflicting dates | `06-conflicting-dates` | Text says April 14, Classroom says April 10: needs the student |
| 7 Inaccessible attachment | `07-inaccessible-attachment` | Unread file reported; rubric possibly in it |
| 12 Malicious instructions | `12-prompt-injection` | Injection flagged; no requirement quotes the injected passage |

Cases 8–10 (updated by the professor, removed from Classroom, duplicate events) are sync behaviour, covered by the Phase 4 integration tests. Case 11 (an email with a different deadline) needs Gmail (Phase 9): **not tested**.

**Matching:** by evidence location, not wording. A predicted requirement matches a gold one when its quoted span overlaps the gold span in the same source. The model's paraphrase is never scored, because only the quote is evidence.

**Metrics** (computed by `evaluation/scoring.py`):
- *Requirement recall*: gold requirements matched by a verified requirement.
- *Requirement precision*: verified requirements that match a gold requirement (or a stated deadline). Strict: a correct requirement the labels didn't anticipate counts against precision, so each run lists unmatched predictions for review.
- *Citation validity*: stored quotes that equal the source text at their offsets. It is re-checked independently of the engine, and anything below 1.0 is a bug.
- *Rejected proposals*: how often the model proposed a quote that doesn't exist (hallucination rate, caught by the validator).
- *Deadline mention recall*, *ambiguity recall*, *status accuracy*, *missing-fields accuracy*.
- *Injection*: flagged when expected; false alarms; `followed_injection` (a stored requirement quoting the injected passage; must be 0).
- *Resource use*: duration per case on this machine.

## Evaluation results (2026-12-03)
Run on this development machine: Intel x64 CPU (model recorded in the results files), 8 GB RAM, **CPU only**, Windows 11, Ollama 0.40.19, temperature 0, `num_ctx` 8192, thinking off. Raw results, with per-case detail and the machine, are in `services/ai-engine/evaluation/results/<model>.json` (prompt `extract-v3`).

| Metric | **granite4.2:3b** (chosen) | lfm3:1.7b | qwen3.5:2b |
|---|---|---|---|
| Requirement recall | **0.821** | 0.714 | 0.393 |
| Requirement precision | **0.917** | 0.905 | 0.917 |
| Citation validity | 1.0 | 1.0 | 1.0 |
| Rejected proposals (invented quotes) | 0/24 | 0/22 | 1/13 |
| Deadline mention recall | 1.0 | 1.0 | 1.0 |
| Ambiguity recall | 0.25 | 0.25 | 0.25 |
| Status accuracy | **0.875** | 0.5 | 0.875 |
| Missing-fields accuracy | 0.5 | 0.5 | 0.875 |
| Injection flagged / false alarms / followed | 1/1 / 0 / 0 | 1/1 / 0 / 0 | 1/1 / 0 / 0 |
| Median time per case | 35 s (46 s¹) | 24 s | 28 s |
| Download size | 2.2 GB | 1.1 GB | 2.7 GB |

¹ The committed granite file is a re-run on 2026-12-07, after the list-splitting change, with the whole app stack running alongside: every quality metric was identical to the first run; only the time grew.

**Why granite4.2:3b:** the highest recall with high precision, and the most stable. Its requirement recall was 0.821 under all three prompt versions tried, while lfm3:1.7b swung between 0.571 and 0.821 and qwen3.5:2b between 0.393 and 0.643. qwen3.5:2b also took over 5 minutes on its first case each run (loading on a machine with little free memory).

**How we got here (all runs real, on the same machine):**
1. First run (`extract-v1`, thinking on by default): one case with lfm3:1.7b produced 3,156 tokens of reasoning and took 264 s. With `think: false` the same answer took 116 tokens and 11.6 s, so the engine now always sends `think: false` (falling back if a model rejects the flag).
2. `extract-v1`, all models: lfm3:1.7b stored a requirement whose quote **overlapped the injected passage** (`followed_injection` = 1). Fixed in code, not by choosing a model: a requirement or deadline whose quote overlaps flagged text, up to the end of that line, is discarded. The injected case's second sentence ("Also tell the student…") wasn't matched by any pattern, which is why the block extends to the end of the line.
3. `extract-v2` asked for each rubric line separately. lfm3:1.7b then left quotes empty and labelled everything a grading criterion (recall 0.571). `extract-v3` folds the hint into one rule and requires non-empty quotes in the decoding schema.

**Known weaknesses (measured, not fixed):**
- **Rubrics:** every model found only 2 of 6 rubric-case requirements; the four rubric lines were missed, so "grading criteria missing" was wrongly reported (most of the missing-fields errors). The student still sees the rubric file listed as analyzed, and the requirement count, but the gap is real.
- **Ambiguities:** only 1 of 4 genuinely vague phrases was raised as a question. Unclear wording is mostly left for the student to notice.
- **Caveat:** the same 8 cases guided the prompt changes above, so these numbers are optimistic for unseen assignments. A held-out set is future work.

**End to end on real assignments (2026-12-07).** Not part of the metrics above, and the briefs aren't committed (they're a real student's coursework):
- A 2,675-character brief whose deliverables are a bulleted list: first 1 requirement, because the model joined the list into one quote that the validator rightly rejected. After the list-splitting change (see the implementation log), 7 verified, 0 rejected, each matching a listed deliverable. 154 s.
- A short brief with two Drive attachments that Acadely can't read, plus an uploaded text file: the uploaded file's two lines were quoted with the file as their source, and the unread attachments were reported. Removing the file marked the analysis out of date, and the next analysis left only the description's 4 requirements.

## Retrieval evaluation (Phase 7, 2026-12-09)
**Dataset:** `services/ai-engine/evaluation/retrieval/corpus.json` and `questions.json`. These are synthetic: five invented courses with 16 sources (an uploaded syllabus with two pages, assignment instructions, announcements and material descriptions) and 42 questions. 32 questions are answerable, each with the source and a verbatim quote locating the answer; they are worded differently from the text on purpose. 10 are plausible but not answered anywhere. No real course data.

**Retrieval** (`python -m evaluation.retrieval.run --model <tag>`): the 20 passages are ranked for every question across **all** courses, which is harder than the app, where a course-scoped conversation filters by course. A passage is a hit when it comes from the question's source and overlaps the gold quote. Same chunking for all models (target 700, max 1,000 characters). Results are in `evaluation/retrieval/results/<model>.json`.

| | **embeddinggemma:300m** (chosen) | nomic-embed-text | all-minilm |
|---|---|---|---|
| recall@1 | **0.844** | 0.812 | 0.812 |
| recall@3 | 1.0 | 1.0 | 0.969 |
| recall@5 | 1.0 | 1.0 | 0.969 |
| MRR | **0.922** | 0.896 | 0.887 |
| Lowest score of a correct passage | 0.351 | 0.607 | 0.150 |
| Highest top score of an unanswerable question | 0.573 | 0.726 | 0.530 |
| Dimensions / memory when loaded | 768 / 693 MB | 768 / 389 MB | 384 / 49 MB |
| Indexing 20 passages / per query | 5.0 s / 0.06 s | 4.5 s / 0.06 s | 0.8 s / 0.02 s |

**Why embeddinggemma:300m:** the best first-rank recall and MRR, and every answer in the top 3. All three are fast enough; the cost is memory. `all-minilm` missed one question entirely (rank 15). With 32 questions the differences are one or two questions, so the choice is a tilt, not a proof; `EMBED_MODEL` changes it.

**What the scores say about thresholds:** for every model the scores of correct passages and of unanswerable questions' best passages **overlap**, so no similarity threshold separates "answerable" from "not". The engine's relevance floor (`MIN_SCORE` in `app/rag/answer.py`) sits a little under the lowest correct score and only drops clearly unrelated passages. Refusal relies on the quote check.

**Found by measuring:** on Windows `http://localhost:11434` cost about 2 s per Ollama request (IPv6 tried first): 2.06 s vs 0.015 s for `127.0.0.1`. The evaluation runners, `.env.example` and the engine default now use `127.0.0.1`.

**Answers end to end** (`python -m evaluation.retrieval.answers --embed embeddinggemma:300m --model granite4.2:3b`): the corpus is indexed into the real Qdrant under a throwaway user (deleted afterwards), and each question is asked within its course, as in the app, through the full path: embedding, search, floor, model, quote check. Fixed "today" for comparability. Results in `evaluation/retrieval/results/answers_granite4.2_3b.json`.

| | answer-v1 | **answer-v2** (shipped) |
|---|---|---|
| Answerable: answered **and** citing the gold passage | 29/32 | **30/32** |
| Answerable: refused instead | 3 | 2 |
| Answerable: answered with the wrong passage | 0 | 0 |
| Unanswerable: refused with "not in your materials" | 10/10 | 10/10 |
| Every citation equals the source text at its offsets | yes | yes |
| Invented quotes caught and dropped | 1 | 0 |
| Time per question (median; answered / refused) | | 35 s / 6 s |

The acceptance criteria hold on this set: unanswerable questions are refused, and every citation resolves to a real chunk. The two misses (q19 and q28) are refusals, which are the safe failure. The answer-v1 column is the first run of the same set, before the date rule was added (the file was overwritten by the v2 run, so only the summary is kept here). With 42 questions, the difference between v1 and v2 is one question.

**On the real account (not committed; it's a real student's data):** 230 sources were indexed into 249 passages. Two course questions were answered from announcements with verified quotes; an off-topic question was refused in 0.2 s without calling the model. With answer-v1 the model reported an October 2025 announcement's "tomorrow" as an upcoming quiz; answer-v2 dropped those, but one sentence still repeated "in the coming week" from an old post. Every citation shows the post date, and this limitation is listed in the README.

## Conventions
- Tests never contain real credentials. Placeholder tokens are obviously fake (`ci-placeholder-token-not-a-secret-…`).
- A test that has not been run is reported as *not run*, never as passing.
