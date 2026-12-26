# Implementation Log

## 2026-11-30 — Phase 0: Research & architecture
**Done**
- Inspected the environment: empty project directory. Node 26.13.1, npm 11.20.0, git 2.56.1 and Python 3.15.2 are present. Docker, uv, MongoDB, Redis and Ollama are absent.
- Verified Classroom method scopes from the official REST reference (courses.list, courseWork.list, studentSubmissions.list, announcements.list, courseWorkMaterials.list, registrations.create).
- Confirmed from Google docs that the Gmail `gmail.readonly` scope is restricted (verification plus security assessment when data is stored on servers).
- Confirmed the Next.js 16.3 GA release and Node 26's move to LTS (Oct 2026), and checked PyTorch wheel availability (no Windows 3.15 wheels).
- Wrote architecture.md, database.md, google-integration.md, api-reference.md, security.md, roadmap.md (with the risk register) and README.md.

**Decisions**
- npm workspaces instead of pnpm, because it needs no extra tooling.
- Python 3.13 pinned via uv, for wheel availability.
- Qdrant for vectors behind an interface.
- Google API calls only in the TypeScript zone. The AI engine never holds credentials.
- Drive attachments via `drive.file` + Picker rather than restricted `drive.readonly`.
- Custom OAuth/OIDC with DB sessions.
- Monorepo root is the project directory itself (`D:\Acadely`), not a nested `academic-agent/` folder.

**Not done / not verified**
- No code, no dependencies installed, nothing run.
- Exact package patch versions are to be resolved at install time (Phase 1).
- Redis 8 + BullMQ compatibility, `drive.file` access to teacher-owned attachments, and MongoDB self-managed vector search are all unverified.
- agent-workflows.md, testing.md and deployment.md are scheduled for Phases 6, 10 and 11.

## 2026-11-30 — Phase 1: Project initialization
**Done**
- git repository (`main`). npm workspaces monorepo: `apps/web`, `apps/worker`, `packages/{config,database,queue,shared-types,validation}`.
- `apps/web`: create-next-app 16.4.6 (App Router, Turbopack, Tailwind 4.3, Cache Components on), shadcn/ui 4.23 (`radix-nova` style, Radix base), next-themes and TanStack Query providers, security headers, `GET /api/health` (Mongo, Redis and AI-engine checks; 503 when anything is down, including invalid config).
- `apps/worker`: BullMQ 6.7 maintenance queue with an idempotent heartbeat job scheduler, health server on :4100, throttled structured logging with redaction, graceful shutdown.
- `packages/database`: collection catalogue for all 21 collections in docs/database.md, baseline `$jsonSchema` validators (required fields, ObjectId `userId`), all indexes including TTL and unique dedupe indexes, and an idempotent `npm run db:init`.
- `services/ai-engine`: FastAPI 0.165 / Pydantic 2.14 on Python 3.13, uv-locked. Public `/v1/health`; every other route sits behind a constant-time service-token check; structlog JSON with key redaction.
- Docker Compose (Mongo 8.0.38, Redis 8.12.0 with `noeviction` + AOF, Qdrant 1.20.2 unprivileged, Ollama 0.40.19 behind the `llm` profile; app services behind the `app` profile; data ports bound to 127.0.0.1). Dockerfiles for web (standalone), worker and ai-engine.
- `.env.example`, `.editorconfig`, `.gitattributes`, Prettier, ESLint (flat config), GitHub Actions CI (TS, Python and Mongo integration jobs).
- Checks run and passing: Prettier, ESLint, typecheck in 6 TS workspaces, 20 Vitest tests (3 integration tests skipped without Mongo), web production build, ruff, mypy strict and 5 pytest tests. Manual endpoint verification is in docs/testing.md.

**Decisions and deviations (with reasons)**
- **TypeScript 5.9.3, not 7.0.** npm `latest` is TypeScript 7.0, the native compiler. The create-next-app 16.4.6 template pins `^5`, and typescript-eslint 8.74 supports `<6.1`.
- **ESLint 9.39.5**, although ESLint 9 is marked end-of-support. ESLint 10 is blocked because eslint-config-next depends on eslint-plugin-react, -import and -jsx-a11y, none of which declare ESLint 10 support yet. Revisit when they do.
- **MongoDB 8.0** rather than the newer 9.0 major, for maturity and ecosystem compatibility. Revisit before deployment.
- **Added `packages/queue`** (not in the brief's structure), so web and worker share queue names and retry policy without duplication.
- **Root `.env` loading** through `infrastructure/scripts/with-root-env.mjs`, which wraps the dev scripts. Two alternatives were tried and failed: `@next/env`'s `loadEnvConfig` caches its first load, and Next rejects `--env-file` when it forwards it through `NODE_OPTIONS` to build workers.
- **`NODE_ENV` is not set in `.env`.** Next and Docker set it, and setting it there produced a non-standard NODE_ENV during `next build`.
- **Next `output: "standalone"`** only when `NEXT_OUTPUT=standalone` (Docker build), because `next start` doesn't support standalone output.
- **Heavy AI dependencies** (LangGraph, Sentence Transformers/PyTorch, PyMuPDF) are deferred to the phases that use them, to keep Phase 1 lean.
- Empty subfolders from the brief (worker `queues/jobs/workers`, ai-engine `agents/graphs/...`) are created when they get code.

**Problems hit and fixed**
- **Windows Smart App Control** blocked uv's venv launcher and the unsigned python-build-standalone `_ctypes.pyd`. Fix: official signed Python 3.13.17 via `py install 3.13`, a venv made with stdlib `venv`, and tools run as `python -m`. mypy uses its pure-Python build.
- **RTL tests leaked DOM** between tests (Vitest globals off). Fixed with an explicit `cleanup` in `test/setup.ts`.
- **`/api/health` returned 500** when env loading failed. It now returns 503 with `config: down` and logs variable names only.
- **The worker was silent and unreachable without Redis**, because health started after a blocking call. Health now starts first and errors are throttled.
- `uv init` wrote a name and email from the global git config into `pyproject.toml`. They were removed, since they aren't needed.

**Docker verification (later the same day, after Docker Desktop 29.9.3 was installed)**
- Data stores up and healthy. `db:init` is idempotent (21 collections). Mongo integration tests pass 3/3. All health checks `ok`, natively and fully containerized. The heartbeat path works end to end, the scheduler stays unique across worker restarts, and the services recover from a Redis outage without restarting. Details are in docs/testing.md.
- Fixed: `web.Dockerfile` didn't copy `infrastructure/scripts`, which the build script needs. `ai-engine/app/config.py` raised `IndexError` in the container because the root `.env` lookup assumed the checkout's folder depth; it is now optional, with tests for both layouts.

**Phase 1 acceptance:** met. Remaining unverified: the GitHub Actions run (no remote yet).

## 2026-11-30 — Phase 2: UI foundation
**Done**
- Design system: indigo/violet oklch tokens with semantic success, warning, info and destructive (plus soft variants), light and dark themes, a brand mark, and 25 shadcn/ui components (Radix).
- View models for the API and UI (`packages/shared-types/src/academic.ts`), and a settings schema shared with the future `PATCH /api/settings` (`packages/validation/src/settings.ts`).
- Time handling (`lib/time`): exact vs. date-only deadlines, overdue rules, Monday-start calendar grids, and a time-zone cookie flow with manual override.
- Pages: landing, sign-in (permission explanation), and the demo workspace (dashboard, assignments, assignment detail, calendar, settings). Plus a not-found page, skeletons, empty states, toasts, a confirmation-style dialog and a skip link.
- Assignment detail: original text with evidence highlighting next to the AI interpretation, missing fields, ambiguities with student clarification, conflict resolution, task plan (required vs. labeled suggestions, estimates labeled), validation checks and file status.
- Playwright + axe E2E suite, added to CI as an `e2e` job. Details in docs/testing.md and docs/frontend.md.

**Decisions and deviations**
- **Demo lives only under `/demo`.** There are no `/app` routes until Phase 3 (no sign-in exists, so they would have nothing honest to show). Feature components take props, so Phase 3 adds thin pages.
- **"Continue with Google" is disabled, with an explanation**, rather than a button that does nothing.
- **Removed the `motion` package** (listed in the brief's stack). Its JS entry animations rendered content at `opacity: 0` in server HTML, invisible until hydration and entirely without JS. CSS-only animation (tw-animate-css + scroll-driven `.reveal`) does the job with no hidden content. It can be re-added when an interaction genuinely needs it.
- **Local edits to shadcn components:** `CardTitle` renders a heading; `use-mobile` uses `useSyncExternalStore`. Both are marked in the code.
- **404 status for unknown dynamic ids:** with Cache Components + Partial Prefetching, unknown `/demo/assignments/[id]` pages return 200 + `noindex` with the not-found UI (documented Next.js behavior). `ensureStatic = "navigation"` would force a 404, but it requires a fully static route, and this page reads a cookie. Top-level unknown routes return 404.
- Reminder configuration lives in Settings (lead time). Scheduling arrives in Phase 8. Email notifications are shown, disabled and labeled "Phase 8".

**Not done / not verified**
- No real data path. Every page except `/api/health` runs on demo data until Phase 3.
- Pages for Courses, Assistant and Activity are not built (Phases 3, 7 and 6).
- E2E has run locally only; the CI run awaits a GitHub remote.

## 2026-11-30 — Phase 3: Google sign-in and Classroom courses
**Done**
- `packages/security`: AES-256-GCM with a versioned keyring (rotation), random tokens, SHA-256 and constant-time compare.
- `packages/google`: OAuth (state, PKCE S256, nonce, offline access, incremental auth, ID-token verification with nonce, refresh, revoke), granted-scope capabilities, a read-only Classroom client (pagination, retries with Retry-After, error categories, no truncated listings), course normalization, and student-facing error guidance (browser-safe `@acadely/google/errors` entry).
- `packages/database`: repositories for users (identity by Google `sub`), sessions (hashed, sliding and absolute expiry), OAuth states (single use, browser-bound, 10 min), connected accounts (tokens only via `getGoogleAccountCredentials`), courses (complete-listing sync, "unavailable" not deletion), audit and sync runs, and export/delete driven by the collection catalogue.
- Web: auth routes (start, callback, logout, disconnect, session), courses list and sync, settings GET/PATCH, account export and delete. `guardApi` (session → CSRF → rate limit); a session data-access layer; `/app` dashboard, courses and settings; sign-in page with real button, configuration state and error messages.
- Worker: `sync` queue consumer running the course sync; skips with a warning when Google isn't configured.
- CI: integration job runs all Mongo suites; E2E job starts MongoDB and Redis.

**Decisions**
- Custom OAuth + database sessions (no auth framework), as planned in Phase 0: full control over granted scopes, encrypted token storage and revocation order.
- Browser-binding cookie on the OAuth state, beyond the plan, to block login CSRF.
- Email reuse by a different Google account is refused, not merged.
- Disconnect and delete revoke at Google first. If that fails, nothing is deleted.
- Rate limiting fails open when Redis is down (availability over strictness; health reports it).
- `FORBIDDEN` (403) added to the error catalogue for CSRF failures.
- Signed-in navigation shows only Dashboard, Courses and Settings; Assignments and Calendar join in Phase 4 with real data.

**Not done / not verified**
- **Real Google sign-in has not run.** It needs the OAuth client from docs/google-integration.md §4. PKCE acceptance by Google for confidential clients, and refresh-token lifetime in Testing mode, are confirmed only by that run.
- Assignment, coursework, announcement and material sync is Phase 4. `listCourseWork` exists and is unit-tested but unused.
- Scheduled (periodic) sync is Phase 4. Today sync runs on sign-in and on demand.

### 2026-11-30 — Phase 3 verified with real Google
- First real sign-in (university Workspace account, app in Testing mode): account connected and active, refresh token stored encrypted, 34 courses synced on sign-in in 1.9 s. Audit trail correct. PKCE accepted by Google.
- **Fixed:** Google returned `classroom.student-submissions.me.readonly` for the granted coursework scope, so Acadely showed coursework as "not granted" and would have blocked Phase 4. It's now treated as an alias, with a regression test using the real scope string.
- **Fixed:** an E2E deletion test could leave its fixture user behind on failure; it's now registered for cleanup. The leaked fixture data was removed from the local database.
- Setup lessons for the README: Google Cloud needs a personal account ("No organization") when the school account can't create projects; the school account goes in **Test users**. On Windows, answer **Y** to "Terminate batch job", and run web and worker in separate windows.

## 2026-12-01 — Phase 4: Assignment sync
**Done**
- `packages/google`: `listMySubmissions` (one call per course), `normalizeCourseWork`, `normalizeDue` (UTC, no invented times), `submissionStatus`.
- `packages/security`: `canonicalJson` and `contentHash` (key-order-independent SHA-256).
- `packages/database`: versioned `syncCourseAssignments` (immutable source versions with field diffs; detected, updated, deadline_changed, removed and restored events; race-safe), assignment queries, sync runs with `classroom` scope, `partial` status and named counts.
- Worker: `runClassroomSync` (courses → coursework + submissions, per-course failure isolation, retry semantics) and a `schedule-syncs` maintenance job every `SYNC_INTERVAL_MINUTES`.
- Web: real `/app/assignments`, `/app/assignments/[id]` (change history), `/app/calendar`, dashboard with real data and an activity feed from the audit log; assignment API routes.

**Decisions**
- Coursework content changes reset `verificationStatus` to `pending`, because an analysis of an old version must not be shown as current (Phase 5).
- A first sync logs one summary instead of N "detected" events; later syncs log individual changes.
- Audit metadata holds field names and dates only, never assignment text.
- The real app hides demo-only interactions (Mark reviewed) until they can be persisted, and shows "Awaiting analysis" instead of "Needs your review: 0".
- Playwright's server runs without Google credentials (determinism).

**Verified on real data:** 34 courses, 109 assignments, 10.4 s; idempotent re-sync (109 unchanged, 0 new versions); background schedule ran on its own; the omitted-minutes `dueTime` shape was seen and handled.

**Not done**
- Announcements and course materials are not synced yet (Phase 7 needs materials; announcements with Gmail in Phase 9).
- Deadline-change notifications to the student come in Phase 8 (the events exist and are audited).
- Server-side filtering and pagination for `/api/assignments`.

## 2026-12-02 — Phase 5: AI assignment analysis
**Done**
- `services/ai-engine`: parsers for PDF (pypdf), DOCX (python-docx) and text, with the type detected from the bytes; `/v1/parse`. Quote matching with original offsets (`quotes.py`), injection patterns (`injection.py`), month-name date reading for conflict checks (`dates.py`), an Ollama client with schema-constrained decoding, and `analyze()`: the model proposes, deterministic code verifies and decides. `/v1/analysis/run` and `/v1/models`.
- `packages/ai-client` (new): typed client for the AI engine, used by web and worker; responses validated with Zod; HTTP errors mapped to stored categories with retryability.
- `packages/database`: `assignmentAnalyses` runs (one active per assignment by a partial unique index), `assignmentRequirements`, `sourceEvidence`, `documents` repositories.
- Worker: `analysis` queue consumer (concurrency 1). It sends the description and the student's uploaded files, stores evidence and requirements, and updates the assignment only if it's still the same version. Temporary failures requeue; the last one is recorded. The worker also applies the database schema on startup.
- Web: Analyze button with live status, file upload and removal, analysis mapped into the existing Instructions and Checks panels, honest dashboard counts, and activity entries.
- Evaluation: 8 labelled cases (brief cases 1–7 and 12), a location-based scorer and a runner that writes results only from real model runs.

**Decisions**
- **Local model through Ollama** (the student's choice): free, private, nothing leaves the machine. The model is chosen by measurement on this 8 GB, CPU-only machine, not assumed.
- **Schema-constrained output + verbatim quotes.** The model can only emit the extraction shape, and only quotes found in the sources survive. Status, missing fields and checks are computed, never generated.
- **Rejected proposals are stored but never shown as requirements.** The count appears in the Evidence check and the interpretation header.
- **Original files aren't kept**, only extracted text. Unreadable files are refused with the reason.
- **Classroom Drive attachments aren't fetched** (that would need the Drive scope or the Picker); the student uploads a copy, and unread attachments are listed in every analysis. A same-name upload counts as the copy.
- **Clarifications aren't stored yet**, so the real app shows the questions without the "Add your clarification" button (demo keeps it).
- **Dates:** only month-name dates are compared with Classroom's. Numeric dates (4/5) depend on the writer's locale and are skipped. A one-day gap is treated as a time-zone difference.
- **pypdf instead of PyMuPDF:** BSD license and pure Python. PyMuPDF is AGPL and ships native binaries that Smart App Control may block.
- **mypy in a Linux container on Windows:** its `librt` dependency ships only a compiled module, which Smart App Control blocks. The setting stays on; CI runs mypy natively.
- Fixed in passing: the web and worker Dockerfiles didn't copy the `google` and `security` workspace manifests.

**Not done / not verified**
- Rubric criteria are often missed and few ambiguities are raised (measured; see docs/testing.md). Not fixed.
- The evaluation set also guided the prompt, so its numbers are optimistic; no held-out set yet.
- Automatic analysis after a sync (only on-demand for now; a CPU model takes minutes per assignment).
- Reading Classroom Drive attachments directly; OCR for scanned PDFs.
- Storing student clarifications (`POST /api/assignments/:id/clarifications`).

## 2026-12-03 — Phase 5: real model evaluation
**Done**
- Ollama installed (models stored on D:). Three small models evaluated on all 8 cases: granite4.2:3b, lfm3:1.7b, qwen3.5:2b. Results committed under `services/ai-engine/evaluation/results/`.
- `think: false` on every request (with a fallback): reasoning traces made one case take 264 s instead of 12 s on this CPU.
- Found by evaluation: a model stored a requirement quoting the injected passage. Now a requirement or deadline quoting flagged text (to the end of its line) is discarded in code, and the Prompt injection check says how many were.
- Quotes must be non-empty in the decoding schema (one model emitted empty quotes). Prompt is now `extract-v3`.

**Decisions**
- **granite4.2:3b** as the default model: best and most stable recall with high precision; about 35 s per assignment on this machine.

## 2026-12-07: Phase 5, end to end with real Classroom data
**Done**
- Ran the full stack (web, worker, AI engine, Ollama with granite4.2:3b, MongoDB, Redis) signed in with a real student account; Classroom sync of 34 courses and 109 assignments.
- **Found on a real assignment:** a Final Year Project brief (2,675 characters) whose deliverables are a bulleted list. The model joined six list lines into one quote ("A; B; C"), which appears nowhere, so the validator rejected it and only 1 requirement survived. Now a quote that isn't found whole is split at semicolons and line breaks; if *every* piece is found verbatim, each becomes its own requirement, described by its own words. If any piece is missing, the whole proposal is still rejected. Re-run: 7 verified, 0 rejected, each matching a deliverable in the brief.
- Upload path checked in the real app: a `.txt` file added to an assignment with two unread Drive attachments showed as *Read*; the next analysis quoted it with the file name as the source; removing it and analyzing again left only the description's requirements. The test file was deleted afterwards.
- **Found:** after adding or removing a shared file, the previous analysis wasn't marked out of date, so a removed file's requirements stayed on screen without a hint. An analysis is now stale when the set of readable uploads differs from the files it read, and the notice says "The assignment or your shared files changed".
- **Found:** an AI-engine API test read `AI_MODEL` from the developer's `.env` and called the real model. The test fixture now pins `AI_MODEL` empty; no test can reach a real model.

**Not done / not verified**
- Analyses of real briefs took 115–155 s on this CPU (longer than the 35 s median on the short evaluation cases).
- The upload check used a text file; PDF and Word parsing is covered by unit tests, not by this manual run.

## 2026-12-09: Phase 6, planning agent
**Done**
- `services/ai-engine`: a LangGraph planning graph (`propose` → `validate` → `approval`) with checkpoints in MongoDB (`langgraph-checkpoint-mongodb`). The runner is idempotent per thread: it starts, continues from a checkpoint, re-reports a pause, or returns a stored result. Endpoints `/v1/agent/plan/run` and `/v1/agent/plan/resume`. Threads are bound to their user.
- Deterministic validation of the model's plan:
  - required tasks must cite verified requirements;
  - everything else is a labelled suggestion (at most 5);
  - dependencies point only to earlier tasks;
  - any requirement the model missed becomes a task of its own;
  - each correction is reported as a note.
- `packages/database`: `agentExecutions` (one active run per assignment by a partial unique index), `agentTasks` (versioned plans; only the current version kept), and `approvalRequests` (one per run). Account deletion also deletes LangGraph checkpoint threads.
- Worker: an `agent` queue driving plan and resume jobs, with retries that continue from the checkpoint. Audit entries `plan.*` and `approval.*`.
- Web:
  - Endpoints: `POST/GET /api/assignments/:id/plan`, `PATCH /api/tasks/:id` and `POST /api/approvals/:id`.
  - UI: a *Create plan* control with run status and the agent's step log, an approval card (*Replace with new plan* / *Keep current plan*), and task check-offs saved in the real app.
  - Plan progress shows on assignment cards and in the dashboard's "Tasks done" stat. Activity entries cover planning.
- Docs: new [agent-workflows.md](agent-workflows.md); database, security §7, API reference, architecture, testing and README updated.

**Decisions**
- **Approval gate on a real internal action:** replacing a plan that holds the student's progress. v1 has no external actions, so this is what exercises the interrupt and resume path.
- **The engine stores only checkpoints**; the worker stores results. The thread id is the execution id, so retries and account deletion find the same thread.
- **No time estimates.** A duration from a small local model would be a guess presented as a number, so `estimateMinutes` stays null in the real app.
- **Plans only from verified requirements** of the latest completed analysis. Without one, `409 analysis_required` and the button is disabled with the reason.
- **AI engine in a Linux dev container on Windows** (risk R15 happened): Smart App Control blocks `ormsgpack`, which the checkpointer needs. `scripts/check.sh` replaces `typecheck.sh` and runs ruff, mypy and pytest there. CI starts MongoDB for the Python job so the kill test runs.
- The real dashboard now shows the "Tasks done" stat, computed from stored plan progress (it was hidden before plans existed).

**Verified**
- Automated: SIGKILL of a process mid-run after the model step, then a resume against MongoDB with no second model call.
- Manually with the real stack (granite4.2:3b, a real analysed assignment):
  - A first plan took 153 s (151 s in the model step).
  - Then the engine container was killed mid-run. The worker requeued (`ai_engine_unreachable`), and after a restart the same thread continued (2 → 5 checkpoints) and finished as `replaced`.
  - Approval by hand: ticked a task, planned again, approved on the card; the paused thread resumed and replaced the plan (audit: requested → approved → replaced).
- **Found by the manual run:** the model put requirement labels in titles ("(R3)"), which could mislabel a task. Labels are now stripped in code and the prompt is `plan-v2`; re-run gave clean titles and added coverage tasks for two requirements the model skipped.

**Not done / not verified**
- The first task tick in the dev server didn't save when the page was reloaded within 2 s, while the new route was still compiling. A second tick saved. Not reproduced in the production build (E2E passes); if it recurs, the UI shows "Couldn't save the task" only when the request fails, not when it is cut off by leaving the page.
- Analysis is still a single engine call, not a graph.
- No cancel, no task text edits, no automatic planning after analysis.
- Plan quality isn't evaluated beyond the deterministic checks. In the first manual run one task cited all 7 requirements (valid, but coarse).

## 2026-12-09: Phase 7, RAG assistant
**Done**
- **Sync:** Classroom course materials and announcements are stored in a new `coursePosts` collection (title, text, attachment references, link); posts that disappear are marked unavailable.
- **AI engine (`app/rag/`):**
  - chunking with exact offsets (target 700, max 1,000 characters, so no evaluated model truncates);
  - Ollama embeddings with each model's documented prompts;
  - a Qdrant REST store (one collection per model; every query filtered by `user_id`);
  - grounded answers (`answer-v2`): relevance floor, schema-constrained segments, a verbatim-quote check per citation, and the fixed refusal.
  - Endpoints `/v1/index/info|source|delete` and `/v1/assistant/answer`.
- **Worker:** an `index-sources` job on the `documents` queue, queued after every sync, upload and deletion. It indexes new and changed sources (content hash + embedding model), skips unchanged ones and removes passages of deleted ones. `documentChunks` now chunks any source type.
- **Web:**
  - conversation API (start, follow-up, list, delete; rate limit 20/min);
  - an Assistant page with numbered citations, quoted sources linking to the assignment or Classroom post, and a "Not in your materials" card;
  - a second citation check against the student's stored chunks;
  - account deletion removes the student's vectors first.
- **Evaluation:**
  - retrieval recall@k and MRR for three embedding models;
  - an end-to-end answer evaluation (answer correctness, refusals, citation resolution) on a synthetic labelled set.
  - Results only from real runs: docs/testing.md.

**Decisions**
- **Embeddings through Ollama, not Sentence Transformers:** no PyTorch in the engine on an 8 GB laptop, and Ollama is already running. Model `embeddinggemma:300m`, chosen by the evaluation (best recall@1 and MRR; the trade-off is 693 MB loaded).
- **Refusal by verification, not by a score threshold:** the evaluation showed answerable and unanswerable score ranges overlap for every model. The floor only drops clearly unrelated passages.
- **No streaming:** a sentence is shown only after its quote is verified, so answers are returned whole (documented in the API reference).
- **Each question answered on its own:** no conversation history in the prompt. This keeps the prompt small and stops instructions being carried across turns. Follow-ups that depend on earlier turns are a known limitation.
- **Assistant not in the demo:** it needs real synced materials, and demo answers would be invented.
- Engine and evaluation default to `127.0.0.1` for Ollama: `localhost` cost ~2 s per request on Windows (measured).

**Verified**
- Automated: 98 engine tests (including the store against a real Qdrant), worker/database/web integration suites against real MongoDB, and 3 assistant E2E tests (including axe).
- **Answer evaluation** (granite4.2:3b + embeddinggemma:300m, answer-v2): 30/32 answerable questions answered citing the right passage, 2 refused, 0 wrong; 10/10 unanswerable questions refused; every citation resolves.
- **Real data:** indexing the real account took one job: 230 sources, 249 passages, nothing unchanged on the first run. Questions about quizzes and late policy were answered from announcements with verified quotes (one invented quote was caught and dropped), and an off-topic question was refused in 0.2 s without calling the model.
- **Found by the real run:** with `answer-v1` the model turned an October 2025 announcement's "tomorrow" into an upcoming quiz. `answer-v2` adds today's date (the student's time zone) and a rule about relative dates in dated posts; the stale items disappeared, but one sentence still repeated "in the coming week" from a two-month-old post. The date is shown with every citation; the limitation is documented.
- **Also found:** the Assistant page loaded data outside `<Suspense>` (Next.js warning); fixed like the other pages.

## 2026-12-10: Phase 8, deadline monitoring and notifications
**Done**
- **Worker:** a `scan-notifications` job on the `notifications` queue, scheduled for every student every `NOTIFICATION_SCAN_MINUTES` (default 5) and queued after each sync. It creates deadline reminders, deadline-change alerts, new-assignment alerts and a daily summary from stored data. Rules in `apps/worker/src/notifications/` (pure functions); design in docs/architecture.md §3.5.
- **Database:** notification repository (create-once by idempotency key, list, unread count, mark read, mark all read); `users.detectedTimezone`; a `sourceVersions` index for recent changes.
- **Web:** the workspace bell menu shows stored notifications, polls every minute, saves read state, and shows browser pop-ups for new ones while a tab is open (when allowed in Settings). API: `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, `POST /api/settings/detected-timezone`. Settings text updated; email is labelled "Not built".

**Decisions**
- **Scan stored state instead of reacting to sync events.** A sync that fails after storing part of its changes is retried, and the retry sees nothing new, so event-driven alerts could be lost. Reading `sourceVersions` makes scans repeatable; the unique key makes repeats no-ops.
- **Date-only deadlines are reminded from the start of the due day** in the student's zone (the earliest moment the deadline can be). No time is invented for the deadline, and the reminder can't be late.
- **Lead hours are elapsed hours.** Across a DST change, "24 hours before" isn't the same wall-clock time the day before; tested.
- **The start of a day is searched for, not assumed.** Node's tzdata (2026e) shows the spring DST day starting at 01:00 in Santiago, Havana, Beirut and the Azores.
- **The browser's zone is stored** (`detectedTimezone`) because the real account had no zone saved: pages used a cookie the worker can't read. Without any zone, date-only reminders and summaries wait rather than guess.
- **New-assignment alerts need two signals:** first seen after the first full sync, and created in Classroom within 7 days. The first alone would announce old work from a course that failed to load earlier.
- **Not built:** email (needs a mail service and its credentials), push notifications with no tab open, and an integration-failure notification (the connection banner already shows broken connections).

**Verified**
- Unit: 33 time-rule tests (DST, skipped midnight, date line, messages, summary). Integration on real MongoDB: 9 scan tests including the simulated-week replay (exactly 12 notifications, no duplicates, under parallel and repeated scans and a replayed sync), and 3 repository tests (20 concurrent inserts → 1).
- **Found while testing:** the Phase 6 E2E test "progress is saved" failed 3 times out of 3. Ticking a task and reloading at once cancelled the save request, so the tick was lost (the race noted under Phase 6; the workspace's extra requests on load made it reproducible). Fixed in the app, not the test: task ticks are sent with `keepalive`, so the browser finishes them after the page unloads. 5 out of 5 runs passed afterwards.
- **Real account:** after the restart the browser zone (Asia/Karachi) was stored and the scheduled scan ran: `{"reminders":0,"changes":0,"detected":0,"summary":0}, needsTimezone 0`. That is the correct result for the data: the only deadline change in the last week is on work already turned in, the next open deadline is more than 7 days away (so its 24-hour reminder isn't due), and the scan ran before 07:00 local time, so no summary yet.

## 2026-12-10: Phase 9, Gmail deadlines and conflicts
**Done**
- **Google package:** `GmailClient` (list ids with paging and a cap, get messages with retries and error categories), query building, sender-domain check, body extraction (`packages/google/src/gmail.ts`).
- **Sign-in:** `intent=connect_gmail` with incremental authorization and forced consent; the callback requires the same account and returns to Settings on failure.
- **AI engine:** `POST /v1/email/deadlines` (prompt `email-v3`), verification in code (docs/architecture.md §3.6), a 16-email synthetic evaluation with a runner and scorer.
- **Worker:** `sync-gmail` job on the `sync` queue (after each Classroom sync, on settings save, on Check now); reconcile of email claims with Classroom into conflicts and a `review_required` notification; reminders and summaries use the deadline the student chose.
- **Database:** Gmail settings on the user; `emailMessages`, `deadlineClaims`; `conflicts` with a unique key per claim and Classroom value; `assignments.studentDue` and `effectiveDue`.
- **Web:** Settings card (connect, domains, check now, delete email data, last check, open conflicts); live conflicts on the assignment page with both sources; `PUT /api/gmail/settings`, `POST /api/gmail/scan`, `DELETE /api/gmail/data`, `POST /api/conflicts/:id/resolve`.

**Decisions**
- **School domains only, 30 days** (the student's choice). The sender's domain is checked in code because Google's docs don't define how `from:` matches a bare domain; a lookalike domain (`uni.edu.evil.com`) is recorded and never sent to the model.
- **No bodies stored.** Only ids, sender, date, outcome, and for a message with a deadline the subject and two quotes. A failed engine call stores nothing, so the message is retried.
- **The email must name the assignment; code decides which.** The first prompt asked the model to quote the name; it copied names from the list instead (recall 0.09). Code now finds the name in the email (nearest assignment name before the date in the sentence, or the subject when it names exactly one). That also refuses "Lab 4 (not Lab 3) is due …", accepting a miss over a wrong date.
- **Letters label the list.** With numbers, the model picked item 3 for "Lab 3".
- **A deadline from email never applies itself.** It can only open a conflict. The student's choice of the email's date applies only while Classroom still shows the date they decided against; when Classroom changes, Classroom applies again and the comparison restarts. Classroom data is never modified.
- **Classroom with no due date vs. an email with one is a conflict**, not an automatic fill-in: the student confirms.
- **Delete email data keeps Google's grant.** Revoking only Gmail isn't possible with one token; Disconnect revokes everything.

**Verified**
- Unit: Gmail client 9; engine 117 (19 email, 2 evaluation). Integration (real MongoDB): Gmail scan 7. E2E: 2 Phase 9 tests.
- **Email evaluation** (granite4.2:3b, CPU): v1 7/16 exact, recall 0.09; v2 12/16, 0.64; v3 15/16, precision 1.0, recall 0.909; no claims on any negative, none from the injected line. The same cases guided the prompt changes, so v3 is optimistic.
- **Not verified with a real mailbox:** the Gmail API isn't enabled in the Cloud project yet (docs/google-integration.md §4 step 2a). Docker Desktop had stopped during the pause; it was restarted to run the integration tests.

## 2026-12-10: Phase 10, security and QA
**Done**
- Security sweep E2E that discovers every API route from the file system and checks sign-in, CSRF, origin, unknown ids, token leaks and headers (`apps/web/e2e/security.spec.ts`).
- Content-Security-Policy and Cross-Origin-Opener-Policy on every response; HSTS for https production.
- Injection: four new detection patterns; an attack suite through analysis, email and the assistant; the assistant now drops citations of flagged text.
- Data export covers every user-scoped collection.
- Accessibility and overflow checks for all signed-in pages (light, dark, phone).
- Worker health server bound to loopback by default; npm advisory fixed; Python dependencies checked against OSV.
- Report: [test-report.md](test-report.md).

**Decisions**
- **Discover routes, don't list them.** A hand-written list of routes in the sweep would miss the next one added; reading `app/api/**/route.ts` makes a forgotten guard fail the suite.
- **CSP keeps `'unsafe-inline'` for scripts.** A nonce makes every page dynamic (no caching of static shells); the remaining directives still block plugins, framing, foreign forms and base-tag tricks. Accepted as low and documented.
- **New injection patterns were checked for false alarms** on ordinary course text about AI policy ("Do not use ChatGPT…", "AI use policy: …"), replies and rules; a pattern that flags a teacher's AI policy would train students to ignore the warning.
- **Python advisories via OSV**, querying package names and versions from `uv.lock`, instead of installing an audit tool.

**Verified**
- See [test-report.md](test-report.md): all suites pass; 0 npm and 0 Python advisories; no open critical or high findings.
- **Found while testing:** E2E timing tests fail when the CPU is saturated by the local model (3 failures in a run during an evaluation, 0 on an idle rerun). Recorded as P10-8, not hidden by longer timeouts.

## 2026-12-10: Phase 11, deployment
**Done**
- `infrastructure/deploy`: production Compose file, Caddyfile, `production.env.example`. Only Caddy publishes ports; MongoDB (root user), Redis (`requirepass`) and Qdrant (API key) require credentials; every service has a health check.
- AI engine: optional `QDRANT_API_KEY`, sent as Qdrant's `api-key` header (tested).
- Web image: `APP_URL` is a build argument, because Next.js computes the HTTPS-only headers at build time.
- `infrastructure/scripts/backup.sh`, `restore.sh` and `qdrant-snapshots.py`: MongoDB archive plus Qdrant snapshots, checked after writing; restore stops writers and always restarts them.
- Docs: [deployment.md](deployment.md), [privacy-policy-template.md](privacy-policy-template.md).

**Decisions**
- **One server with Compose and Caddy.** The app needs a local model next to its data; a managed platform would split that and send course content elsewhere. Caddy gives HTTPS with no certificate handling.
- **Redis is not backed up.** It holds queue state only; the worker re-creates its schedules at start.
- **Credentials stay inside the containers** in the backup scripts (`sh -c` with the container's own environment), so they never appear in the host's process list or shell history.
- **The privacy template was checked against the code**, which corrected two first-draft statements: the student's own grade is stored with the submission state, and every processed email leaves a small record (id, sender, date, outcome) so it isn't read twice.

**Verified**
- Deployed from the guide into a fresh Compose project ([deployment.md § Verification](deployment.md#verification)). The run found three problems, all fixed: the engine image's venv not on `PATH`, a failed restore leaving web and worker stopped, and a Windows path in the archive check.

## 2026-12-10: Phase 12, portfolio
**Done**
- README: what it does, screenshots (from `/demo`, sample data only; refresh with `SCREENSHOTS=1 npx playwright test e2e/screenshots.spec.ts --project=desktop`), measured results, a Mermaid architecture diagram, deployment links.
- [demo-script.md](demo-script.md): a 5–7 minute walkthrough of the demo plus an optional live part; each step checked against the demo E2E tests (the first draft named the wrong assignments for two steps).

**Found while taking screenshots**
- **Quote check accepted fragments across words.** In the demo, "in C" was highlighted inside "round-rob**in C**PU". The engine's `find_quote` had the same plain substring search, so a model quoting "in C" would have been verified by text that never says it. Quotes must now start and end on word boundaries, and the first whole-word occurrence is used (engine and demo data, with tests). Re-running the analysis, email and assistant evaluations gave the same results as before, so no stored quote in those datasets depended on a fragment.
- Highlight segments had horizontal padding, which split words where two quotes overlapped. Removed.
- Settings offered an editable "Model" field that nothing read: the engine always uses the server's `AI_MODEL`. Replaced with an explanation (each analysis and plan already names its model). The demo now names the shipped model (`granite4.2:3b`) instead of `llama3.1:8b`.

**Verified**
- Fresh clone from GitHub on this machine, following only the README: `npm install` (2 min), `.env` from the example with new secrets, the engine venv (`py -V:3.13 -m venv`, `uv sync`), `npm run db:init` (24 collections), `npm run dev:web`, `npm run dev:worker`, and the engine's dev container: `/api/health` returned `ok` for MongoDB, Redis and the AI engine; the worker's health was `ok`; `/demo/dashboard` 200. A separate database name was used so the existing data wasn't touched.

## 2026-12-13: flaky E2E tests (P10-8)
**Done**
- Reproduced the failures deterministically with Chrome's CPU throttling (`Emulation.setCPUThrottlingRate`), then instrumented `history.replaceState` to see who changed the URL.
- **App bug found:** on a first visit, `TimezoneCookie` sets the zone cookie and calls `router.refresh()`. The refreshed page's commit rewrites the URL from the router's own state, which never saw a hash added by a plain anchor, so `#main` (skip link) or `#gmail` disappeared about a second later. Every `router.refresh()` in the app (sync, analysis, uploads) could do the same. Fix: `components/hash-sync.tsx` re-states the URL on each `hashchange`; Next.js syncs native `replaceState` calls into its router ("Native History API" in the Next.js docs), so later refreshes keep the hash.
- Tests: a regression test (skip link during the first-visit refresh at 6× throttling; fails without the fix, 2/2); the assignment-detail test waits for the navigation before asserting content.

**Decisions**
- **Fix the router sync, not the time-zone code.** A first attempt restored the hash when the refresh's transition ended, but in this Next.js version the transition ends before the refresh commits (seen in the instrumented log), so it restored too early. Syncing on `hashchange` doesn't depend on that timing and covers every refresh.
- **Throttling instead of longer timeouts.** Longer timeouts would have hidden the hash bug; throttling made it reproducible in 4 of 5 runs.

**Verified**
- Formerly flaky tests, 4 repeats each with every CPU core busy: 12/12. Full E2E suite with every core busy: 99 passed, 0 failed. `npm run check` passes.

## 2026-12-14: Gmail on a real mailbox
**Done**
- Connected Gmail for one test user (incremental consent; the Classroom grants were kept and `gmail.readonly` added).
- **Diagnostics gap found:** the first scans failed with `permission_denied`, a category Google also uses for a missing scope or a school block. The worker now logs Google's own reason (`googleReason`, e.g. `SERVICE_DISABLED`) with the failed scan; never message content. Integration test added. The cause was the Gmail API not being enabled in the Cloud project.

**Verified**
- After enabling the API: 5 messages listed and read from the school domain (last 30 days), 0 sender mismatches, 0 with a deadline, 0 claims, 0 conflicts; no subject or body stored. A second scan skipped all 5 as already processed. Only counts and outcomes were looked at.
- `npm run check` passes; worker Gmail scan integration tests 8/8.

**Not done / not verified**
- No real email stated a deadline, so extraction and conflict creation on real mail are still covered only by the synthetic evaluation and the integration tests.
- Speed: 436 s for 5 messages on CPU (about 87 s each with `granite4.2:3b`). The 20-message cap per scan keeps one scan under about half an hour on this machine.

## 2026-12-14: landing page copy
**Done**
- Checked each landing-page claim against the code and corrected the ones that described unbuilt or old states: "In development" (now "Open source · self-hosted"), "files you share" and "Drive access only to files you pick" (no Drive scope is requested; Drive attachments are uploaded as copies), "using a remote provider" (the engine only uses Ollama), "marked when it's general knowledge" (the assistant says "Not in your materials" instead), "drafts labeled as AI-assisted" (no drafts; analyses and plans name their model), and the "Google sign-in is being built next" FAQ.
- docs/google-integration.md §2.3 now says Drive access is not implemented.
- The landing E2E test fails if any of those phrases come back.

## 2026-12-15: assignments whose instructions are only in a file
**Found while testing with a real account**
- An assignment with no description and only a Drive attachment was shown as "Validation failed", and only the Checks & files tab said why. Nothing had failed: there was no text, so the model was never called. This is common: 79 of 111 synced assignments had no description, 69 of them with a Drive attachment.

**Done**
- New analysis outcome `no_instructions` ("No instructions to read"), set by the engine when there is no text. `validation_failed` now only means that text was read and nothing could be verified. Analyses stored before this keep their old status until run again.
- The Instructions tab names the unread attachments and offers the upload there, before or after an analysis.

**Verified**
- `npm run check`; engine checks (165 tests); desktop E2E for the app and accessibility specs: 50 passed, including a new test for this case. Checked on the real assignment that showed the problem.

**Not done**
- Reading Drive attachments directly (docs/google-integration.md §2.3). Until then the student uploads each file.

## 2026-12-15: attachments from Google Drive
**Done**
- **Add from Google Drive** on an assignment: Google's own picker, limited to that assignment's attachments, then the chosen files are read like uploads (docs/google-integration.md §2.3). PDF, Word, text, and Google Docs, Sheets and Slides.
- Uploads and picks share one storage path (`lib/server/store-document.ts`). A file picked again replaces its earlier copy.

**Decisions**
- **The picker's OAuth-URL flow instead of the JavaScript picker.** The JavaScript one needs an API key and an access token in the browser; Acadely promises that Google tokens never get there. The URL flow also reuses the registered callback.
- **The Drive token is used once and not stored.** It covers only the picked files, so there is nothing to refresh and nothing extra to leak. It isn't revoked, because Google's revocation removes the whole grant.
- **Files are read during the callback**, not by the worker: the worker would need the token. At most 10 files of 20 MB.

**Found while testing**
- E2E tests timed out at random (a different test each run) while the real worker was running: it shares Redis and MongoDB with the tests, picked up their queued analyses and plans, and loaded the 3 GB model on an 8 GB machine. With the worker stopped: 101 passed.

**Verified**
- `npm run check`; web server integration tests 30 (8 new: token never stored, replay, another student or browser, changed files, limits, each error); worker 85; database 45; full E2E 101 passed, 8 skipped.

**Not verified**
- A completed download from real Google, and so whether teacher-owned Classroom files can be opened this way.

**Follow-up: first run on real Google**
- The client type is accepted: the picker opened, returned the chosen file's id, and the token exchange succeeded.
- The download failed because the Google Drive API wasn't enabled in the Cloud project. The message on the assignment page named that cause, and nothing was stored. The file was uploaded by hand instead.

## 2026-12-26: a demo that can be shared as a link
**Done**
- A server with no environment variables serves the landing page and the demo, so the demo can be hosted alone (docs/deployment.md §11).
- Link preview title, text and image; a link to the source in the footer.

**Found while testing**
- On such a server the sign-in page crashed instead of saying sign-in isn't set up: `AI_ENGINE_TOKEN` is required, and reading the configuration threw. The E2E server always has a token, so no test saw it. `authConfig()` now reports it as not configured, with unit tests, and `/api/auth/google` checks the configuration before the rate limit, which needs Redis.

**Verified**
- A fresh clone, installed with `npm ci` and built and started with no `.env`: landing, demo and sign-in pages load without browser errors.

- Live on Vercel at https://acadely-five.vercel.app: landing, sign-in and all demo pages, on desktop and phone sizes, with no browser errors or sideways scrolling; the preview image loads for LinkedIn's user agent. The first deployment failed its type check because Vercel installs only the web app's own packages and `vitest` was declared only at the root; it is now a dev dependency of `apps/web`.

**Not verified**
- How LinkedIn itself shows the preview.

## 2026-12-27: a visual identity of its own
**Done**
- New palette (chalkboard green, white, highlighter yellow), typeface (Schibsted Grotesk), logo and tab icon; the old look was the common indigo-violet gradient, and the tab icon was still the framework's default.
- Landing page rebuilt around the product's one idea: a marker sweeps over the teacher's sentence and the finding appears beside it. The demo is now the first button.
- App: green sidebar, summary strip instead of five cards, highlighter on quotes and on the selected requirement.

**Decisions**
- **Yellow has a meaning.** It marks evidence, the current place (today, the active page) and demo mode, so it isn't used as decoration in the app.
- **E2E runs with reduced motion.** Every animation ends in the static state, which is what the tests check; accessibility was also checked once with motion on, after the animations ended.

**Found afterwards**
- The calendar labelled assignments with no due date "date only", as if they had a date without a time. They now say "no due date", with a test.

**Verified**
- `npm run check`; full E2E: 100 passed, 9 skipped, and 1 failure in a test that looked for the old highlight class, which passes with the new one. No WCAG 2.1 A/AA violations on 7 pages in light and dark with motion on.
