# Acadely

**An evidence-based AI academic assistant.** Acadely connects to a student's Google Classroom (and optionally Gmail), keeps track of assignments and deadlines, analyzes assignment requirements with traceable evidence, and helps the student plan and learn. It never invents academic information.

> **Project status: Phase 10 complete: security and QA** ([test report](docs/test-report.md): no open critical or high findings; an API security sweep, a prompt-injection suite, CSP, and accessibility checks on every signed-in page). Phase 9 added school email deadlines and conflicts. With Gmail connected (opt-in), Acadely reads recent mail from the student's school domains, keeps a deadline only when the email's own sentence states it and names the assignment (checked in code), and shows a conflict when Classroom says otherwise; nothing changes until the student chooses. On 16 synthetic emails: precision 1.0, recall 0.909. Earlier phases: deadline reminders and a daily summary, a cited assistant over the student's own materials, assignment sync with version history, quote-backed requirement analysis, and a planning agent with checkpoints and approval. Explore with sample data at `/demo`. See [docs/roadmap.md](docs/roadmap.md) and the measured results in [docs/testing.md](docs/testing.md).

## Why
Students spread across several courses have to check Classroom, email and attached documents every day to know what is due and what is actually being asked of them. Acadely does that checking continuously and shows, for every piece of information, **where it came from**.

## Principles
1. **Zero guessing.** A missing due date stays `null`, and an unspecified language stays unspecified. Every extracted requirement links to an exact quote in the source, and deterministic code verifies that the quote really exists.
2. **Conflicts are surfaced, not resolved silently.** When email and Classroom disagree, the student decides.
3. **Student control.** The agent may read, analyze, plan and remind. It does not submit work, send email or contact anyone, and any future external action requires explicit approval.
4. **Privacy first.** Minimum Google scopes, local models by default, and full export and deletion.

## Architecture
```
Next.js 16 web (UI + API) ──► Redis/BullMQ ──► Node worker (Google sync) ──► FastAPI + LangGraph AI engine
          │                                          │                               │
          └──────────────────── MongoDB ─────────────┴───────────── Qdrant · Ollama ─┘
```
Google credentials exist only in the TypeScript services. The AI engine processes content and never holds tokens. Details: [docs/architecture.md](docs/architecture.md).

## Repository layout
```
apps/web              Next.js 16 app: UI and Route Handlers (app/api/**)
apps/worker           BullMQ workers and schedulers (health on :4100)
services/ai-engine    FastAPI service, Python 3.13 (uv project)
packages/config       Shared tsconfig presets
packages/database     MongoDB client, collection catalogue, validators, indexes, init script
packages/queue        Queue names, retry defaults, Redis connection helpers
packages/shared-types Cross-service TypeScript types
packages/validation   Zod schemas: environment, API error format
infrastructure/       Dockerfiles, scripts (with-root-env.mjs)
docs/                 Architecture, database, API, security, Google, roadmap, testing, log
```

## Prerequisites
| Tool | Version | Notes |
|---|---|---|
| Node.js | 26 LTS (`.nvmrc`: 26.13.1) | |
| Python | **3.13**, official python.org build | On Windows: `py install 3.13`. See *Windows notes* below. |
| uv | 0.13.x | `py -m pip install --user uv` (then run as `py -m uv`) or see the uv docs |
| Docker Desktop | current | Runs MongoDB, Redis and Qdrant |
| Ollama | current | Runs the AI model locally for assignment analysis ([ollama.com/download](https://ollama.com/download)). Optional: everything except analysis works without it. |

## Getting started

1. Install JavaScript dependencies:
   ```bash
   npm install
   ```
2. Create your environment file and a service token:
   ```bash
   cp .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
   Paste the printed value into `AI_ENGINE_TOKEN` in `.env`.
3. Set up the AI engine environment:
   ```bash
   cd services/ai-engine
   py -V:3.13 -m venv .venv
   py -m uv sync
   cd ../..
   ```
   On macOS/Linux use `python3.13 -m venv .venv`, or simply `uv sync`.
4. Start the data stores and create collections and indexes:
   ```bash
   docker compose up -d
   npm run db:init
   ```
5. Run the services, one terminal each:
   ```bash
   npm run dev:web                     # http://localhost:3000
   npm run dev:worker                  # health: http://localhost:4100/health
   cd services/ai-engine && .venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
   ```
   (`.venv/bin/python` on macOS/Linux.) **On Windows with Smart App Control on**, the native engine can't load the LangGraph checkpointer (see *Windows notes*). Run it in its Linux dev container instead, which reloads on code changes and reaches Ollama on the host:
   ```bash
   docker compose --profile dev up -d --build ai-engine-dev   # http://localhost:8000
   ```
6. For assignment analysis, install Ollama, pull a model and name it in `.env`:
   ```bash
   ollama pull granite4.2:3b   # the measured default; see docs/testing.md "Evaluation results"
   ```
   Then set `AI_MODEL=granite4.2:3b` and restart the AI engine. On an 8 GB machine without a GPU, keep to models of about 1–4 B parameters; an analysis takes from several seconds to a few minutes.
   For the assistant, also pull the embedding model and set `EMBED_MODEL=embeddinggemma:300m`:
   ```bash
   ollama pull embeddinggemma:300m   # chosen by the retrieval evaluation; 622 MB
   ```
   The worker indexes the student's materials after each sync; Qdrant (started by `docker compose up -d`) stores the vectors.
7. Check everything is connected: open http://localhost:3000/api/health. It returns `200` with every service `"ok"`, or `503` naming the services that are down.

Full stack in containers instead: `docker compose --profile app up --build`.

## Environment variables
All variables live in the single root `.env` (see [.env.example](.env.example)). The TypeScript services validate them at startup with Zod (`packages/validation/src/env.ts`), and the AI engine validates them with pydantic-settings. Errors name the variable, never its value.

| Variable | Used by | Default |
|---|---|---|
| `APP_URL` | web | `http://localhost:3000` |
| `MONGODB_URI`, `MONGODB_DB` | web, worker, ai-engine | `mongodb://localhost:27017`, `acadely` |
| `REDIS_URL` | web, worker | `redis://localhost:6379` |
| `AI_ENGINE_URL` | web, worker | `http://localhost:8000` |
| `AI_ENGINE_TOKEN` | all | **required**, ≥ 32 chars |
| `LOG_LEVEL` | all | `info` |
| `WORKER_HEALTH_PORT`, `WORKER_HEARTBEAT_MS` | worker | `4100`, `60000` |
| `SYNC_INTERVAL_MINUTES` | worker | `30` (min 5): background Classroom sync interval |
| `NOTIFICATION_SCAN_MINUTES` | worker | `5` (1–60): how often reminders and summaries are checked; a reminder can be this late |
| `OLLAMA_URL` | ai-engine | `http://127.0.0.1:11434` (on Windows, `localhost` adds ~2 s per request) |
| `AI_MODEL` | ai-engine | empty: analysis answers "No AI model is configured" until set |
| `AI_TIMEOUT_S` | ai-engine | `600`: limit for one model call |
| `QDRANT_URL` | ai-engine | `http://localhost:6333` |
| `EMBED_MODEL` | ai-engine | empty: the assistant answers "isn't set up yet" and nothing is indexed until set |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | web, worker | empty. Without them, sign-in shows "not set up" and the worker doesn't start course sync. Setup: [docs/google-integration.md §4](docs/google-integration.md). |
| `TOKEN_ENCRYPTION_KEYS` | web, worker | **required for sign-in**: `v1:<base64 32 bytes>` (generator in `.env.example`). Encrypts Google tokens at rest. |

## Testing
```bash
npm run check          # prettier, eslint, typecheck, unit tests (all TS workspaces)
cd services/ai-engine
.venv/Scripts/python -m ruff check . && .venv/Scripts/python -m ruff format --check .
sh scripts/check.sh            # ruff, mypy (strict) and pytest in the Linux dev container
```
`check.sh` also runs the MongoDB-backed kill-and-resume test (it sets `MONGODB_TEST_URI`; start `docker compose up -d` first). On macOS/Linux you can run the tools directly: `uv run ruff check . && uv run ruff format --check . && uv run mypy app tests evaluation && MONGODB_TEST_URI=mongodb://localhost:27017 uv run pytest`.

Analysis quality is measured against a hand-labelled dataset with a real local model:
```bash
cd services/ai-engine
.venv/Scripts/python -m evaluation.run --model granite4.2:3b
```
Browser tests (Playwright + axe accessibility checks) run against a production build:
```bash
cd apps/web && npx playwright install chromium   # once
npm run test:e2e -w @acadely/web
```
MongoDB integration tests run with `MONGODB_INTEGRATION=1 npx vitest run` inside `packages/database`, against `docker compose up -d`. See [docs/testing.md](docs/testing.md).

## Windows notes
- **Smart App Control / Windows Application Control** blocks unsigned executables and DLLs. The uv-managed Python builds (python-build-standalone) are unsigned. Their `_ctypes.pyd` and the virtualenv launcher uv creates are blocked. Use the **official signed** python.org 3.13 (`py install 3.13`), create the venv with `py -V:3.13 -m venv .venv`, and invoke tools as `python -m <tool>`. mypy is installed from its pure-Python build for the same reason (`no-binary-package` in `pyproject.toml`), but one of its dependencies (`librt`) still ships only a compiled module that Smart App Control blocks, so mypy runs in a Linux container. From Phase 6 the LangGraph checkpointer needs `ormsgpack`, a compiled module that is also blocked, so the AI engine itself runs in the `ai-engine-dev` container on this machine and `scripts/check.sh` runs all its checks there. Ruff (a signed binary) still works natively for formatting: `.venv/Scripts/ruff.exe format .`. Smart App Control stays on.
- Ctrl-C on the npm scripts may leave a `next`/`tsx` child process running on Windows. Free the port with `netstat -ano | findstr :3000` and then `taskkill /PID <pid> /F`.

## Documentation
[Architecture](docs/architecture.md) · [Agent workflows](docs/agent-workflows.md) · [Database](docs/database.md) · [API reference](docs/api-reference.md) · [Google integration](docs/google-integration.md) · [Security](docs/security.md) · [Frontend](docs/frontend.md) · [Testing](docs/testing.md) · [Roadmap & risks](docs/roadmap.md) · [Implementation log](docs/implementation-log.md)

## Known limitations
- Gmail access uses a Google *restricted* scope. Public production use requires Google verification and an annual security assessment, so it is opt-in and limited to test users until then.
- Classroom attachments are not read from Google Drive yet. To include one in an analysis, the student uploads a copy (PDF, Word or text). Unread attachments are listed in every analysis, so nothing is presented as complete when it isn't.
- Scanned PDFs (images without a text layer) can't be read: there's no OCR.
- The assistant answers only from text Acadely stores: assignment descriptions, announcements, material descriptions and uploaded files. Most Classroom materials are Drive files, which aren't read yet, so many questions about them get "not in your materials". Each question is answered on its own (follow-ups don't see earlier turns), and a 3 B model sometimes repeats relative wording from an old post ("next week"); every citation shows the post's date.
- Analysis quality depends on the local model. Every requirement shown is backed by an exact quote, but a small model can miss requirements; the evaluation report says how often.
- Notifications appear in the app's bell menu, and as browser pop-ups only while an Acadely tab is open. There's no email and no push service yet. Reminders for deadlines without a time, and the daily summary, need your time zone: it's taken from your browser the first time you open the workspace.
- Schools can block third-party access to Classroom. In that case Acadely shows the error and offers manual upload.

## License
[MIT](LICENSE). Third-party dependencies keep their own licenses. Note that PyMuPDF, planned for document parsing in Phase 5, is AGPL-licensed; see the risk register in [docs/roadmap.md](docs/roadmap.md).
