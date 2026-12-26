# Acadely — Roadmap & Risk Register

Phases follow the project brief. A phase is complete only when its acceptance criteria pass. Results are recorded in `docs/implementation-log.md`.

## Environment findings (2026-11-30, this machine)

| Tool | Found | Needed for | Action |
|---|---|---|---|
| Node.js | 26.13.1 ✅ | web, worker | — |
| npm | 11.20.0 ✅ | workspaces | — |
| git | 2.56.1 ✅ | VCS | `git init` at the start of Phase 1 |
| Python | 3.15.2 ⚠️, plus 3.13.17 ✅ | ai-engine | Official signed 3.13 installed via `py install 3.13` (Phase 1) |
| uv | ✅ 0.13.10 | dependency management | Installed with `pip install --user uv`, run as `py -m uv` |
| Docker Desktop | ❌ | MongoDB, Redis, Qdrant, Ollama, compose | **User:** install Docker Desktop (WSL2 backend) |
| MongoDB / Redis / Qdrant | ❌ (native) | data stores | Run via Docker Compose, not natively |
| Ollama | ❌ | local LLM | Run via Docker, or install natively for GPU access on Windows |
| pnpm | ❌ | — | Not needed (npm workspaces chosen) |

## Phases

| # | Phase | Key deliverables | Acceptance criteria |
|---|---|---|---|
| 0 ✅ | Research & architecture | Docs in `/docs`, README | Docs reviewed by the student. Open questions answered. |
| 1 ✅ | Project initialization | Monorepo, Next.js 16, Tailwind 4, shadcn/ui, FastAPI skeleton, `packages/*`, Docker Compose, lint/format/typecheck, `.env.example`, CI skeleton | `docker compose up` starts all services. `/api/health` reports every service `ok`. `npm run lint && npm run typecheck && npm test` and `uv run pytest` pass. |
| 2 ✅ | UI/UX foundation | Landing, sign-in, app shell, dashboard, assignments list and detail, calendar, settings, light and dark themes, demo mode | Every page renders with empty, loading and error states. Demo data appears only under `/demo` and is labeled on every screen. Playwright smoke and axe checks pass. |
| 3 ✅ | Auth & Google | OAuth (state/PKCE/nonce), sessions, encrypted tokens, Classroom course/coursework retrieval, disconnect, error handling | Sign-in with a **real** test-user account. Courses list matches Classroom. Revocation verified. No tokens in logs or API responses (tested). |
| 4 ✅ | Sync | Normalization, hashing, versioning, change detection, unavailable detection, schedulers, retries, sync history | Editing a test assignment in Classroom (teacher test account) is detected within one sync interval. Duplicate jobs do not create duplicates. |
| 5 | AI analysis | Pydantic schemas, parsers, quote-backed extraction, deterministic validator, evaluation dataset (12 cases), metrics report | Evaluation report generated from real runs. No field is stored without a verifiable quote. Missing fields are reported as `null` or unknown. |
| 6 ✅ | Agent | LangGraph graphs, Mongo checkpointer, planning, execution log, retries, approval interrupts | Kill the AI engine mid-run, restart it, and the run resumes from its checkpoint. Approval interrupt round-trip is tested. |
| 7 ✅ | RAG & assistant | Chunking, embeddings, Qdrant, cited answers, citation validation, chat UI | Retrieval eval (recall@k) reported. Unanswerable questions are refused with the "not in your materials" message. Every citation resolves to a real chunk. |
| 8 ✅ | Deadlines | Monitoring, reminders, summaries, dedupe, timezone tests | DST, date-line and changed-deadline tests pass. Zero duplicate notifications in the replay test. |
| 9 ✅ | Gmail | Opt-in connection, academic message detection, matching, conflicts | Conflicting email and Classroom deadlines produce a visible conflict that requires student resolution. |
| 10 ✅ | Security & QA | Full test suites, security tests, prompt-injection tests, a11y, responsive | No open critical or high findings. Test report committed. |
| 11 ✅ | Deployment | Production config, images, health checks, backups, privacy template, deployment.md | A fresh environment deploys from the docs alone. |
| 12 ✅ | Portfolio | README polish, diagrams, screenshots, demo script, evaluation results | Another developer reproduces the local setup from the README. |

**Phase 12 status (✅):** README with what Acadely does, screenshots of the demo, a measured-results summary and a rendered architecture diagram; [demo-script.md](demo-script.md). Reproduced from the README in a fresh clone from GitHub (install, settings, engine environment, database init, web, worker, engine): `/api/health` all `ok`. Taking the screenshots exposed a quote-check bug that is now fixed (whole words only; see the implementation log).

**Phase 11 status (✅):** [deployment.md](deployment.md): a single-server Compose stack (`infrastructure/deploy`) behind Caddy with automatic HTTPS, credentials on MongoDB, Redis and Qdrant (new `QDRANT_API_KEY` support in the engine), no published ports except Caddy, health checks on every service, verified backup and restore scripts, and a privacy policy template that matches what the code stores. Deployed from the guide into a fresh Compose project and checked (health, HTTPS, headers, store authentication, a backup/delete/restore round trip); three problems found that way were fixed. A public domain with a real certificate was not available for the test.

**Phase 10 status (✅):** [test-report.md](test-report.md): no open critical or high findings. Seven issues found and fixed (incomplete data export, injection patterns, assistant citations of injected text, missing CSP/HSTS, worker health bound to all interfaces, one npm advisory, an over-broad ignore rule). New: an API security sweep that discovers routes from the file system (401 without a session, 403 without CSRF or from a foreign origin, no 2xx/5xx for foreign ids), a 12-attack injection suite through analysis, email and the assistant, and axe plus overflow checks on every signed-in page in light, dark and on a phone.

**Phase 9 status (✅):** opt-in Gmail connection (incremental consent), school-domain filtering checked in code, quote-backed deadline extraction verified in code, conflicts with Classroom that only the student resolves, and the chosen date used everywhere while it applies (docs/architecture.md §3.6). The acceptance criterion is met by the worker integration tests and E2E tests: a conflicting email and Classroom date produce a visible conflict with both sources, and nothing changes until the student chooses. Email evaluation on 16 synthetic emails: precision 1.0, recall 0.909, no claims on negatives (tuned on the same set; see docs/testing.md). **Real mailbox (2026-12-14):** connect, scan and rescan verified on one test user's school mail (5 messages, none with a deadline); a real email stating a deadline hasn't been seen yet.

**Phase 8 status (✅):** reminders, deadline-change and new-assignment alerts, and the daily summary are created by a periodic scan of stored data with unique idempotency keys (docs/architecture.md §3.5). DST (New York, a skipped midnight in Santiago), date-line (Kiritimati UTC+14, Pago Pago UTC−11) and changed-deadline tests pass. The replay test runs a simulated week (672 steps, each scanned three times, two in parallel, plus a replayed sync) and produces exactly the 12 expected notifications at the expected minutes. Not built: email delivery (no mail service) and push notifications when no tab is open.

**Phase 6 status (✅):** the planning graph with MongoDB checkpoints, the worker driver with retries, the execution log, and the approval interrupt are built and tested (docs/agent-workflows.md). Kill and resume were verified on 2026-12-09: by an automated SIGKILL test after the model step, and by killing the real engine container mid-run on a real assignment. The approval round trip is tested in the engine, the worker and E2E. Not done: analysis is still a single engine call, not a graph; tasks have no time estimates by design.

**Phase 5 status (✅ with known gaps):** code, tests, evaluation dataset and scorer done; three local models evaluated on real runs (docs/testing.md *Evaluation results*); granite4.2:3b chosen. Known gaps: rubric lines are often missed and few ambiguities are raised.

**Phase 3 status (✅):** verified with a real Google sign-in on 2026-11-30: a school account connected, a refresh token stored encrypted, and 34 courses synced. Revocation and disconnect have only been exercised against a fake Google so far; try **Settings → Disconnect** once to confirm with real Google.

## Risk register

| ID | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | Student's school (Workspace for Education admin) blocks third-party Classroom access | Medium | High | Detect `403`, show a clear explanation, and support manual upload as a fallback. Test with a personal Google account and a self-created class. | Dev |
| R2 | Testing needs a Classroom with real assignments | High | High | The student creates a test class with a second Google account acting as teacher, so changes are controllable. Fixtures for automated tests. | Student + Dev |
| R3 | Gmail `gmail.readonly` is restricted: verification plus annual CASA for production | Certain (if shipped publicly) | Medium | Gmail is opt-in and stays in Testing mode (≤100 test users). Production Gmail is documented as gated on verification. | Dev |
| R4 | `drive.file` + Picker may not grant access to teacher-owned Classroom attachments | Medium | Medium | Built 2026-12-15. On real Google the picker and token exchange work; a completed download is not yet verified (google-integration.md §2.3). Fallback: manual upload. Never infer content from titles. | Dev |
| R5 | Local LLM quality is too low for reliable extraction | Medium | High | Quote-backed extraction plus deterministic validation limits damage. Measure on the eval set and pick the model by evidence. Optional remote provider. | Dev |
| R6 | Hardware too weak for local LLM and embeddings (RAM/GPU) | Unknown | Medium | Small models (7–8B quantized, small embedding model). Make model size configurable. Document minimum specs after measuring. | Student to report hardware |
| R7 | Python 3.15 wheel gaps (PyTorch on Windows) | Certain | Medium | Pin Python 3.13 via uv. The Docker image uses 3.13. | Dev |
| R8 | Docker unavailable or slow on Windows | Medium | Medium | Docker Desktop with WSL2. Document native fallbacks for Mongo and Redis. | Student |
| R9 | Fast-moving packages (Next 16.x, BullMQ major versions, LangGraph) introduce breaking changes | Medium | Medium | Pin with lockfiles, read changelogs before upgrades, CI typecheck. | Dev |
| R10 | Classroom `dueTime` defaults (23:59 UTC when unset) are indistinguishable from a deliberate 23:59 | Certain | Low | Store and show exactly what the API returns, with the UTC original visible. Never add our own default. | Dev |
| R11 | Prompt injection via assignment or attachment content | Medium | High | §6 of security.md. Malicious-doc eval cases in CI. | Dev |
| R12 | PyMuPDF AGPL license | Low (portfolio) | Medium (commercial) | Documented. A `pypdf` fallback parser can be swapped in behind the parser interface. | Dev |
| R13 | Free hosting tiers change or disappear | High | Low | Never assume permanence. Deployment docs list self-host options. | Dev |
| R15 | Windows Smart App Control blocks unsigned binaries (uv Python, venv launcher, some compiled wheels; PyTorch DLLs likely) | Certain (this machine) | High for Phases 5 and 7 locally | Signed python.org builds, `python -m` invocation, pure-Python mypy. **Happened in Phase 6:** `ormsgpack` (needed by the LangGraph checkpointer) is blocked, so the AI engine now runs in a Linux dev container (`docker compose --profile dev up ai-engine-dev`) and its checks run there (`services/ai-engine/scripts/check.sh`). Never disable the OS protection on the user's behalf. | Dev + Student |
| R14 | Scope creep (12 phases is a large build) | High | Medium | Strict phase gates. Each phase ships a working vertical slice. | Both |

## Open questions for the student
1. Do you have a Google account with Classroom access, and is it a school (Workspace for Education) account or a personal one? Can you create a test class with a second account as teacher?
2. Machine specs: RAM, and whether you have an NVIDIA GPU with VRAM size. This decides the local model sizes.
3. Are you OK with installing **Docker Desktop** and **uv**?
4. Is a remote LLM provider (with your own API key) acceptable as an *optional* fallback, or should the build be strictly local?
5. Is Gmail integration needed for your own use only (Testing mode is fine), or is a public launch intended?
