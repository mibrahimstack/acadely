# Acadely — System Architecture

Status: **Phase 1**. The infrastructure is implemented: services, health checks, data-store wiring and the shared packages (`database`, `queue`, `validation`, `shared-types`, `config`). Product features are not. Each section records the decision and why it was made. Anything not yet verified against a running system is marked *unverified*.

---

## 1. Goals that shape the architecture

| Goal | Architectural consequence |
|---|---|
| Zero-guessing | Original source content is immutable and stored separately from AI interpretation. Every extracted field points at a verifiable evidence span. Deterministic code, not the LLM, checks those spans. |
| Proactive | Background workers sync on a schedule, independently of the UI. Push notifications (Pub/Sub) can be added later behind the same "source event" interface. |
| Reliable / recoverable | Jobs are idempotent and keyed. LangGraph checkpoints persist to MongoDB. Every workflow run is recorded. |
| Privacy | Google tokens never leave the TypeScript trust zone. The AI engine receives content, never credentials. Local LLMs and local embeddings by default. |
| Cost-efficient | Local Ollama for generation and embeddings by default. Analysis re-runs only when a source content hash changes. |
| Extensible to other LMSs | Each provider sits behind a `SourceProvider` adapter that emits normalized records. Google Classroom is the first adapter. |

## 2. Services

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js UI<br/>React / TanStack Query]
  end

  subgraph TS["TypeScript trust zone (holds Google tokens)"]
    WEB[apps/web<br/>Next.js 16 App Router<br/>Route Handlers]
    WORKER[apps/worker<br/>BullMQ workers + schedulers]
  end

  subgraph PY["Python AI zone (no credentials)"]
    AI[services/ai-engine<br/>FastAPI + LangGraph]
    OLLAMA[(Ollama<br/>local LLM)]
    EMB[Embeddings<br/>via Ollama]
  end

  MONGO[(MongoDB<br/>app data + LangGraph checkpoints)]
  REDIS[(Redis<br/>BullMQ queues, rate limits)]
  QDRANT[(Qdrant<br/>vector index)]
  GOOGLE[[Google APIs<br/>OAuth, Classroom, Drive, Gmail]]

  UI -- HTTPS, session cookie --> WEB
  WEB -- enqueue jobs --> REDIS
  WORKER -- consume jobs --> REDIS
  WEB <--> MONGO
  WORKER <--> MONGO
  WORKER -- OAuth access token --> GOOGLE
  WEB -- OAuth code exchange --> GOOGLE
  WORKER -- internal HTTP + service token<br/>content only --> AI
  WEB -- internal HTTP (chat, streaming) --> AI
  AI <--> MONGO
  AI <--> QDRANT
  AI --> OLLAMA
  AI --> EMB
```

### 2.1 `apps/web` — Next.js 16 (App Router)
- UI pages (marketing, dashboard, assignments, assistant, calendar, courses, activity, settings).
- Route Handlers under `app/api/**` are the only public API.
- Owns the Google OAuth flow (authorization redirect, callback, token exchange, revocation).
- Owns the user session (opaque session ID in an HttpOnly cookie, session row in MongoDB).
- Never calls Google data APIs on a page request. Anything slow is enqueued. One exception: the user's own profile at sign-in.
- Proxies assistant chat to the AI engine as a stream and adds the user's identity and authorization.

### 2.2 `apps/worker` — Node.js background processor
- BullMQ queues: `sync`, `analysis`, `agent` (✅ P6: planning runs and their resumes; see [agent-workflows.md](agent-workflows.md)), `documents`, `notifications`, `maintenance`.
- Job schedulers (BullMQ repeatable jobs) handle periodic Classroom sync per connected account and (✅ P8) notification scans every `NOTIFICATION_SCAN_MINUTES`; retention cleanup is still to come.
- Calls Google APIs with decrypted tokens. It refreshes tokens and marks connections `needs_reauth` when a refresh fails.
- Normalizes provider records, computes content hashes, detects changes and writes source versions.
- Triggers AI analysis by calling the AI engine with **source content only** (text and file bytes), never tokens.
- Dead-letter handling: after the retry budget runs out, a job moves to a failed state. It is recorded in `syncRuns`/`agentExecutions`. (An integration-failure notification is not built; the connection banner shows broken connections.)

**Why Google calls live in TypeScript and not in Python:** one trust zone holds credentials, which keeps decryption keys out of the AI service. An AI service that reads untrusted documents is the component most exposed to prompt injection. It should not have anything to exfiltrate.

### 2.3 `services/ai-engine` — Python FastAPI + LangGraph
- Internal only. It is not exposed to the internet and is authenticated with a shared service token (mTLS optional later).
- Document parsing: PyMuPDF (PDF), python-docx (DOCX), plain text. Exported Google Docs arrive as DOCX or PDF bytes from the worker.
- LangGraph graphs: planning (✅ P6) and the assistant (RAG, Phase 7). Assignment analysis and validation run as a single call (`/v1/analysis/run`), retried whole by the worker. See [agent-workflows.md](agent-workflows.md).
- Checkpointer: `langgraph-checkpoint-mongodb`, so workflow state survives restarts in the same MongoDB.
- Model provider interface: `ollama` (default), with `openai_compatible` as an option. Further providers can be added behind the same protocol. Only structured-output-capable calls are used for extraction.
- Embeddings: Ollama's `/api/embed` with each model's documented query/document prompts (`app/rag/embeddings.py`), model set by `EMBED_MODEL`. Sentence Transformers was planned, but it needs PyTorch in the engine (gigabytes of RAM and disk on an 8 GB laptop), while Ollama is already running for generation.
- Vector store interface: Qdrant implementation first (see §5).

### 2.4 Data stores
- **MongoDB** holds the system of record, LangGraph checkpoints and the audit log. See [database.md](database.md).
- **Redis** holds BullMQ queues and rate-limit counters. It is not a source of truth: losing Redis loses only in-flight jobs, and schedulers re-create them.
- **Qdrant** holds embeddings of course materials. It can be rebuilt from `documents` plus chunk records in MongoDB.

## 3. Key flows

### 3.1 Sign-in and Classroom connection
1. `GET /api/auth/google` creates `state`, a PKCE `code_verifier` and a `nonce`. They are stored in `oauthStates` (TTL 10 min), bound to a pre-auth cookie, and the user is redirected to Google.
2. `GET /api/auth/google/callback` validates `state` (single use), exchanges the code with the PKCE verifier, verifies the ID token (`aud`, `iss`, `nonce`, `exp`), upserts `users` and `connectedAccounts` (tokens encrypted) and creates a session.
3. It records the scopes **actually granted**, which Google returns in the token response. The user can untick boxes on the consent screen, so the UI shows the true permission state.
4. It enqueues the initial `sync:account` job.

Gmail uses **incremental authorization**: separate consent, triggered only when the user enables the feature. Drive files use a consent of their own for each pick (`drive.file` only), and that token is used once and never stored.

### 3.2 Synchronization (periodic)
```
scheduler ──► sync:account(userId)
                ├─ courses.list (studentId=me, courseStates=ACTIVE)
                ├─ for each course: courseWork.list, courseWorkMaterials.list, announcements.list,
                │                   studentSubmissions.list (userId=me)
                ├─ normalize ► hash ► compare with latest sourceVersion
                │     new        → insert assignment + sourceVersion, emit "assignment.detected"
                │     changed    → insert sourceVersion, diff fields, emit "assignment.updated"/"deadline.changed"
                │     missing    → mark source "unavailable" (never hard-delete), emit "assignment.unavailable"
                └─ for detected/changed → enqueue analysis:assignment(assignmentId, sourceVersionId)
```
- Idempotency: `jobId = sync:{accountId}:{windowStart}`, so one sync runs per account per window. Analysis jobs are keyed by `sourceVersionId`, so the same content is never analyzed twice.
- Change detection uses Classroom `updateTime` and a SHA-256 hash of the normalized payload. Both are kept because `updateTime` alone does not cover attachment changes.

### 3.3 Assignment analysis *(✅ P5; planning and notifications in P6/P8)*
```
student clicks Analyze ─▶ web: POST /api/assignments/:id/analyze
   creates an assignmentAnalyses run (queued; one active run per assignment)
   └─▶ Redis "analysis" queue (job id = run id; concurrency 1)
        └─▶ worker: description + the student's uploaded files (extracted text)
             └─▶ AI engine POST /v1/analysis/run
                  1. drop empty sources, cap the total at 18,000 characters (cut reported)
                  2. Ollama, schema-constrained JSON: requirements, deadline mentions and
                     ambiguities, each with an exact quote and source id
                  3. deterministic: find every quote in the sources (offsets, page);
                     reject the rest; compare written dates with Classroom's due date;
                     flag injection (and drop quotes of it); decide missing fields, checks and status
             ◀── result ─ worker stores evidence, requirements and the run; updates the
                          assignment's verificationStatus only if it's still the same version
web polls GET /api/assignments/:id/analysis and shows the stored result
```
Uploads take a separate, synchronous path: `POST /api/assignments/:id/documents` → AI engine `/v1/parse` → `documents` (text only). Files picked from Google Drive take the same path (`lib/server/store-document.ts`) after the OAuth callback downloads them (google-integration.md §2.3). Attachments the student hasn't added are never fetched; the analysis lists them as unread.

The model proposes; code decides. A requirement whose quote can't be found is stored as `rejected` (kept for the record, never shown as a requirement). Status is `no_instructions` when there was no text to read (no description and no readable file; the model isn't called, and the page asks the student to add the file), `validation_failed` when text was read but nothing could be verified, `needs_clarification` when an ambiguity or a date conflict needs the student, and `analyzed` otherwise. A sync that brings a new version resets the assignment to `pending`, and the page marks the old analysis as describing an earlier version.

### 3.4 Assistant (RAG) *(✅ Phase 7)*
Indexing: after every Classroom sync, upload or deletion an `index-sources` job (queue `documents`) compares the student's sources (assignment title + description, course posts with text, processed uploads) with `documentChunks` by content hash and embedding model. Changed sources go to the engine's `/v1/index/source` (chunk ≤ 1,000 characters with exact offsets → embed with Ollama → replace the source's points in Qdrant); the returned chunks are stored in `documentChunks`. Passages of sources that are gone are removed from both.

Answering: `question → embed (Ollama) → Qdrant top 5, filtered by userId (+ courseId when the conversation is scoped) → drop passages under the model's relevance floor → model writes segments, each with passage numbers and verbatim quotes → engine keeps only segments whose quote occurs in the cited passage → web server checks each citation again against the stored chunk → stored and shown`.

If no passage passes the floor, the model isn't called. If no segment survives verification, the answer is the fixed refusal: "I couldn't find this in your materials. Check the course page or ask your instructor." The floor alone can't separate answerable from unanswerable questions (their score ranges overlap in the evaluation; docs/testing.md), so the refusal depends on the quote check. Answers aren't streamed: a segment can be shown only after its quote is verified. The opt-in "General knowledge, not from your course materials" block is not built yet.

### 3.5 Deadline monitoring and notifications *(✅ Phase 8)*
```
maintenance scheduler (every NOTIFICATION_SCAN_MINUTES, default 5) ─┐
classroom sync finished (succeeded or partial) ─────────────────────┤
                                                                    ▼
             "notifications" queue: scan-notifications(userId)  (job id deduped per 30 s)
                └─▶ worker reads stored state and inserts every notification that should exist now:
                     reminders · recent deadline changes · new assignments · daily summary
                     each insert has a unique idempotency key → repeats are no-ops
web: bell menu polls GET /api/notifications every 60 s (and on focus)
```
**Why a scan of stored state, not sync events:** sync events are transient. A sync that fails after storing some courses is retried, and the retry sees no change, so an event-driven notifier would lose that deadline change. The scan reads `sourceVersions` and `assignments`, so a retried, replayed or concurrent scan reaches the same answer, and the unique key `{ userId, idempotencyKey }` turns every repeat into a no-op.

Rules (all deterministic, `apps/worker/src/notifications/rules.ts`):
- **Which work:** open (`not_started`, `in_progress`), still in Classroom, with a deadline that hasn't passed. Turned-in, returned and removed work gets nothing.
- **Reminder time:** `lead` hours (Settings: 1, 6, 24, 48 or 72) before the earliest moment the deadline can fall on. For an exact deadline that is its instant. For a **date-only** deadline (Classroom gave no time) it is the start of that day in the student's zone; no time is invented for the deadline, and reminding against the earliest possible moment means the reminder is never late. Lead hours are elapsed hours, so across a DST change a 24-hour reminder lands at a different wall-clock hour. The start of a day is found by search, not assumed to be midnight: in Santiago, Havana, Beirut and the Azores the spring DST day starts at 01:00.
- **Missed reminders:** if the worker was down when a reminder was due, it is sent on the next scan, as long as the deadline hasn't passed.
- **Deadline changes:** one per recorded source version whose diff includes `due`, within the last 7 days, for open work.
- **New assignments:** first seen after the student's first full sync *and* created in Classroom within the last 7 days, so neither the first import nor a course that failed to load earlier floods the menu.
- **Daily summary:** from 07:00 in the student's zone, once per local date, with counts of open work due today, tomorrow, in the next 7 days, and deadlines missed in the last 7 days. Not created on a day with none of these.
- **Time zone:** `timezone` (Settings) or else `detectedTimezone` (browser). Without either, exact-deadline reminders still work (shown in UTC); date-only reminders and summaries wait and are counted as `needsTimezone`.
- **Channels:** in-app (stored). Browser pop-ups use the Notification API in an open Acadely tab when the student allowed them; there is no push service, so nothing pops up when no tab is open. Email isn't built (it needs a mail service).

### 3.6 Email deadlines and conflicts *(✅ Phase 9)*
Opt-in (docs/google-integration.md §2.4). A `sync-gmail` job on the `sync` queue runs after every Classroom sync, when the student saves Gmail settings, or on **Check now**; one per student per minute.

```mermaid
sequenceDiagram
  participant W as Worker
  participant G as Gmail API
  participant E as AI engine
  participant DB as MongoDB
  W->>G: messages.list (school domains, 30 days)
  W->>DB: which ids are already processed?
  loop up to 20 new messages
    W->>G: messages.get
    W->>W: sender domain check (code)
    W->>E: /v1/email/deadlines (text + open assignments)
    E->>E: model proposes; code verifies
    W->>DB: emailMessages + deadlineClaims (no bodies)
  end
  W->>DB: reconcile claims with Classroom → conflicts, notification
```

1. **Candidates:** the student's open assignments still in Classroom, current ones first, at most 60, labelled A, B, C… in the prompt (letters, because numbered lists were confused with "Lab 3", measured).
2. **Engine** (`app/services/email_deadlines.py`, prompt `email-v3`): no month-name date in the email → `no_date`, the model isn't called. Otherwise the model returns `{assignment_letter, deadline_quote}` pairs. Code keeps one only if the sentence occurs verbatim in the email, holds exactly one readable date (numeric and weekday-only dates are never read), isn't in a quoted earlier message (`> …`), doesn't touch text flagged as aimed at AI systems, **and the email itself names that assignment**: the nearest assignment name before the date in the same sentence must be the chosen one, or, when the sentence names none, the subject must name exactly that one. Names are the full title or its specific part before a colon ("Lab 3"), matched as whole words. A date without a year is read as the one nearest the day the email arrived (within 200 days).
3. **Reconcile** (`apps/worker/src/processors/deadline-conflicts.ts`, deterministic): for each assignment the newest email claim counts. Classroom's deadline is turned into a calendar day in the student's zone (an exact deadline waits if no zone is known). Same day → agreement, and any open conflict is superseded. Different day, or Classroom has no due date → a conflict keyed by `(claim, Classroom due value)` (unique index, so repeated scans can't duplicate it), other open conflicts for the assignment are superseded, and a new one creates one `review_required` notification. Turned-in or removed work supersedes its conflicts.
4. **Resolution** (`POST /api/conflicts/:id/resolve`): the assignment page shows both values with their sources (the Classroom field; the email's sender, date and sentence). Nothing changes until the student chooses. Choosing the email stores `assignment.studentDue` (a date-only deadline with origin `student_provided`); it is the working deadline (lists, calendar, reminders, summaries) **only while Classroom still shows the date the student decided against**. When Classroom changes, Classroom's new date applies again and reconcile compares afresh. Classroom data is never modified. Deciding is refused (`409`) if Classroom changed since the conflict was found.

## 4. Provider abstraction (future LMS support)

```ts
interface SourceProvider {
  id: "google_classroom" | "gmail" | /* future */ "moodle" | "canvas";
  listCourses(ctx): AsyncIterable<NormalizedCourse>;
  listCoursework(ctx, courseRef): AsyncIterable<NormalizedCoursework>;
  listMaterials(ctx, courseRef): AsyncIterable<NormalizedMaterial>;
  listAnnouncements(ctx, courseRef): AsyncIterable<NormalizedAnnouncement>;
  fetchAttachment(ctx, ref): Promise<FetchedFile | AttachmentUnavailable>;
}
```
Everything downstream (hashing, versioning, analysis, UI) consumes the normalized types in `packages/shared-types`. Every normalized record carries `raw`, the provider payload stored verbatim, so no information is lost in normalization.

## 5. Technology decisions

Versions are verified on 2026-11-30 and pinned by lockfiles in Phase 1. Exact patch versions are chosen at install time from the registries.

| Area | Choice | Notes / verification |
|---|---|---|
| Runtime (TS) | Node.js 26 LTS | 26.13.1 installed locally. Node 26 entered LTS in Oct 2026 per the Node release schedule. |
| Web | Next.js 16.4.6, React 19.3 | Installed from npm `latest` on 2026-11-30. |
| TypeScript | 5.9.3 | Not 7.0 (the native compiler). The Next template pins ^5, and typescript-eslint requires <6.1. |
| Lint | ESLint 9.39.5, eslint-config-next, typescript-eslint | ESLint 10 is blocked by eslint-config-next's plugin peer ranges. |
| Styling/UI | Tailwind CSS 4, shadcn/ui (Radix), Lucide, Motion | |
| Forms/validation | React Hook Form + Zod | Zod schemas are shared via `packages/validation`. |
| Data fetching | TanStack Query | Client-side cache for dashboard and lists. |
| DB driver | Official `mongodb` Node driver + Zod-typed repository layer | Avoids an ODM. It gives explicit queries and JSON-Schema validators in the DB. |
| Queues | BullMQ 6.7.10, ioredis 6.1, Redis 8.12 | BullMQ needs Redis ≥ 6.2 and `maxmemory-policy noeviction` (set in compose). Redis 8.12 with BullMQ 6 stays *unverified until Docker runs*. |
| Monorepo | **npm workspaces** | It needs nothing beyond the installed Node/npm. pnpm is not installed, and corepack is no longer bundled with recent Node. Turborepo is not added until build times justify it. |
| Auth | Custom OAuth 2.0 + OIDC using `google-auth-library`, DB sessions | It needs fine control over incremental scopes, recorded granted scopes, encrypted token storage and revocation. Fewer moving parts than a general auth framework. |
| AI service | Python **3.13** (official signed build), FastAPI 0.165, Pydantic 2.14, uv 0.13 lockfile. LangGraph 1.2 and `langgraph-checkpoint-mongodb` 0.5 (✅ P6). On Windows the engine runs in a Linux dev container, because Smart App Control blocks the checkpointer's compiled `ormsgpack` dependency. | PyTorch has no Windows wheels for 3.15. The uv-managed (unsigned) Python is blocked by Smart App Control on the dev machine (see README). |
| LLM | Ollama (local), provider-agnostic interface | Model chosen in Phase 5 by evaluation, not by preference. |
| Embeddings | Ollama embedding models; **`embeddinggemma:300m`** (768-d) | Chosen by the Phase 7 retrieval evaluation over `all-minilm` and `nomic-embed-text` (docs/testing.md). Configurable with `EMBED_MODEL`. |
| Vector store | **Qdrant** (Docker, local) behind `VectorStore` interface | Free, local, payload filtering by `userId`/`courseId`. MongoDB Community vector search was considered. Its self-managed availability and maturity are *unverified*, and the interface allows switching. |
| Docs parsing | PyMuPDF, python-docx | PyMuPDF is AGPL-licensed. That is acceptable for a portfolio/open-source project and is flagged in the risk register for commercial use. |
| Tests | Vitest, React Testing Library, Playwright, Pytest, Ruff, mypy/pyright, `tsc --noEmit` | |
| Infra | Docker + Docker Compose, GitHub Actions | Docker is **not installed** on this machine, which is a user action (see roadmap). |

## 6. Trust boundaries

1. **Browser ↔ web:** a session cookie authenticates every request. Every API handler resolves `userId` from the session and scopes every query by it.
2. **web/worker ↔ AI engine:** a private network and a service token. The AI engine trusts the caller-supplied `userId` only because callers are internal and authenticated. It never accepts requests from browsers.
3. **Untrusted content:** all Classroom text, attachments, emails and uploads. These are passed to the LLM inside clearly delimited data sections. Agent tools are allowlisted and read-only by default. See [security.md](security.md).

## 7. Deterministic vs. LLM responsibilities

| Deterministic code | LLM |
|---|---|
| OAuth, sessions, permissions, scopes | — |
| Scheduling, sync, hashing, diffing, dedupe | — |
| Due dates taken from Classroom structured fields | Spotting *textual* date mentions (always quote-backed, then parsed deterministically) |
| Evidence-span verification | Proposing requirements and quotes |
| Notification creation and dedupe | Wording of summaries |
| Approval gates | Explaining, drafting, tutoring |

The LLM never decides whether an action is authorized.

## 8. Deployment topology (summary)

Local: `docker compose up` runs MongoDB, Redis, Qdrant, Ollama, ai-engine, worker and web. Production options and constraints are in [deployment.md](deployment.md) (Phase 11). Free tiers may be used but are not assumed to be permanent.
