# Acadely — API Reference

Status: **Phase 0 specification**. No endpoint exists yet. Zod schemas in `packages/validation` become the executable source of truth for this document from Phase 1. Each endpoint below is marked with the phase that implements it.

## Conventions

- Base path `/api`. JSON only, except file upload (`multipart/form-data`) and chat streaming (`text/event-stream`).
- **Auth:** every endpoint except `/api/auth/google*` and `/api/health` requires a valid session cookie (`acadely_session`, HttpOnly, Secure, SameSite=Lax). With no session the response is `401`.
- **Ownership:** every resource is looked up with `{ _id, userId: session.userId }`. If it is not found **or not owned**, the response is `404`. We never return `403`, so resource existence does not leak.
- **CSRF:** state-changing methods (`POST`/`PATCH`/`DELETE`) require an `Origin` header that matches the app origin, plus a `x-acadely-csrf` header carrying a double-submit token.
- **Rate limits:** per user and per IP, backed by Redis. Exceeding a limit returns `429` with `Retry-After`. Defaults: 120 req/min general; 10/min for `sync` and `analyze`; 20/min for assistant messages.
- **Pagination:** `?limit=` (1–100, default 25) and `?cursor=` (opaque). Responses include `nextCursor | null`.
- **Times:** ISO-8601 UTC instants. Date-only values are `YYYY-MM-DD` strings.

### Error format
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human-readable, sanitized", "details": [{ "path": "status", "issue": "Invalid enum value" }], "requestId": "req_..." } }
```
| HTTP | code |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` (CSRF check failed) |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT` (e.g. a sync is already running) |
| 413 | `PAYLOAD_TOO_LARGE` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` |
| 422 | `INTEGRATION_NOT_CONNECTED`, `SCOPE_NOT_GRANTED` |
| 429 | `RATE_LIMITED` |
| 502 | `UPSTREAM_ERROR` (Google / AI engine; category in `details`) |
| 500 | `INTERNAL_ERROR` (no stack traces) |

## Health
| Method | Path | Phase | Description |
|---|---|---|---|
| GET | `/api/health` | 1 | `{ status, services: { mongo, redis, aiEngine } }` with `"ok" \| "down"` per service. Public, no details beyond status. |

## Authentication (✅ implemented, Phase 3)
| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/auth/google` | `?intent=signin\|reconnect&returnTo=/app/...` | `307` to Google. Sets the `acadely_oauth` browser-binding cookie (HttpOnly, 10 min, path `/api/auth`). Not configured → `307 /signin?error=not_configured`. Rate limited per IP (20/min). `returnTo` must start with `/app/` (no open redirects). |
| GET | `/api/auth/google/callback` | `?code&state` (or `?error`) | Success: `307` to `returnTo`, setting `acadely_session` (HttpOnly) and `acadely_csrf`. Failure: `307 /signin?error=<code>`, where `<code>` is a Google error category or `state_invalid`, `email_unverified`, `account_mismatch`, `account_conflict`, `not_configured`, `too_many_requests`. |
| POST | `/api/auth/logout` | — (CSRF) | `204`. Deletes the server-side session. |
| POST | `/api/auth/disconnect` | — (CSRF) | `200 { connection, revokedAtGoogle }`. Revokes at Google, **then** deletes stored tokens. If Google is unreachable: `502`, and nothing is deleted. |
| GET | `/api/auth/session` | — | `200 { user: { id, name, email, image, timezone, preferences }, connection: { provider, email, status, capabilities, grantedScopes, lastErrorCategory, connectedAt } \| null }`. Token fields are never included. |

Gmail and Drive connections (`intent=connect_gmail|connect_drive`) arrive in Phases 9 and 5.

## Courses (✅ list + sync implemented, Phase 3)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/courses` | `{ items: Course[], nextCursor: null }`, where `Course = { id, name, section, room, description, sourceUrl, sourceStatus, lastSyncedAt }`. Removed courses have `sourceStatus: "unavailable"`. |
| GET | `/api/courses/sync` | `{ run: { status, trigger, startedAt, finishedAt, counts, errorCategory } \| null }`, the latest sync run (the UI polls this). |
| POST | `/api/courses/sync` | (CSRF) `202 { queued: true }`. Deduplicated per user per minute. `422 INTEGRATION_NOT_CONNECTED` or `SCOPE_NOT_GRANTED` with an explanation. Rate limited (10/min). |
| GET | `/api/courses/:id` | Phase 4 (with assignment counts). |

## Assignments (✅ read + sync implemented, Phase 4; analysis Phase 5)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/assignments` | `{ items: Assignment[], nextCursor: null }`, all of the student's assignments. Filtering and sorting happen client-side for now; server-side filters come when lists grow. |
| GET | `/api/assignments/:id` | Assignment + `originalDescription` + `attachments`. `404` if unknown **or owned by another student** (no existence leak). `analysis`, `tasks` and `conflicts` stay empty until Phases 5–6. |
| GET | `/api/assignments/:id/versions` | `{ items: [{ version, contentHash, retrievedAt, providerUpdatedAt, diff }] }`, newest first. The raw payload is omitted. |
| POST | `/api/assignments/sync` | Alias of `POST /api/courses/sync` (one sync covers courses and coursework). `202`. |
| GET | `/api/assignments/:id/analysis` | ✅ P5. `{ run, analysis, verificationStatus }`. `run`: the latest run `{ id, status, problem, createdAt, finishedAt }` with status queued, running, completed or failed (`problem` is a plain-language reason, never model output). `analysis`: the latest completed one (verified requirements with evidence, ambiguities, missing fields, checks, injection warning, `stale` when the assignment changed since), or `null`. The UI polls this while a run is active. |
| POST | `/api/assignments/:id/analyze` | ✅ P5. `202 { run, created }`. Idempotent: while a run is queued or running, the same run is returned (`created: false`). Rate limit 10/min. `502 UPSTREAM_ERROR` if the queue is down. |
| GET | `/api/assignments/:id/documents` | ✅ P5. `{ items: Attachment[] }`, files the student shared for this assignment. |
| POST | `/api/assignments/:id/documents` | ✅ P5. multipart `file`. PDF, DOCX or TXT detected from the bytes; ≤ 20 MB; ≤ 10 per assignment. `201 Attachment`. `409` duplicate or limit reached; `413` too large; `415` unreadable (reason in `message`, nothing saved); `502` AI engine unavailable (nothing saved). Rate limit 20/min. |
| POST | `/api/assignments/:id/clarifications` | Phase 5. `{ field, value, note }` → stored as `student_clarification` evidence. |
| POST | `/api/conflicts/:id/resolve` | Phase 9 (Gmail vs. Classroom) |

### Assignment (response shape, abridged)
```ts
{
  id: string; courseId: string; title: string;
  originalDescription: string | null;
  due: { date: string; time: string | null; timezone: "UTC"; instant: string | null; origin: DueOrigin } | null;
  status: AssignmentStatus; verificationStatus: VerificationStatus; sourceStatus: "available" | "unavailable";
  source: { provider: "google_classroom"; url: string | null; providerUpdatedAt: string; retrievedAt: string; version: number };
}
```

## Planning agent (✅ Phase 6)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/assignments/:id/plan` | (CSRF, rate limit `plan`: 10/min) Queue a plan built from the latest completed analysis's verified requirements → `202 { run, created }`. Idempotent: while a run is active (queued, running or waiting for approval) that run is returned with `created: false`. `409 CONFLICT` with `details[0].issue` `analysis_required` or `no_verified_requirements`; `502` if the queue is unreachable. |
| GET | `/api/assignments/:id/plan` | `{ tasks: PlanTask[], run: PlanRun \| null, stale }`. `run` has status, outcome, plain-language `problem`, the agent's `steps` and `notes`, and its `approval` (`{ id, status, message, done, total, newTasks }`). `stale` is true when the plan was built from an older analysis than the latest. The UI polls this while a run is active. |
| PATCH | `/api/tasks/:id` | (CSRF) `{ status: "todo" \| "in_progress" \| "done" \| "skipped" }` → `{ task }`. Strict body (other fields `400`). `404` for unknown ids or another student's task. |
| POST | `/api/approvals/:id` | (CSRF, rate limit `plan`) `{ decision: "approved" \| "rejected" }` → `202`. Records the decision (owner only, only while pending) and queues the resume. Repeating the same decision re-queues it (same job id); a different decision on an answered request is `409`. `404` for unknown ids or another student's request. |

Planned but not built: a cross-assignment task list (`GET /api/tasks`), task title and description edits, a list of executions, and cancelling a run.

## Documents (✅ P5 upload and delete; P7 course-level documents and embedding)
Uploads are per assignment: see `POST /api/assignments/:id/documents` above.

| Method | Path | Notes |
|---|---|---|
| DELETE | `/api/documents/:id` | ✅ P5. `204`. Removes the document and its extracted text. Earlier analyses keep the quotes they stored. `404` if unknown or another student's. |
| GET | `/api/documents/:id` | P7 |
| POST | `/api/documents/:id/process` | P7. `202`. Embed into the vector index. |

## Assistant (Phase 7)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/assistant/conversations` | list |
| POST | `/api/assistant/conversations` | `{ courseId?, assignmentId? }` |
| GET | `/api/assistant/conversations/:id/messages` | list |
| POST | `/api/assistant/conversations/:id/messages` | `{ content, allowGeneralKnowledge?: boolean }` → SSE stream of `segment` and `citation` events, then `done` |
| POST | `/api/assistant/messages/:id/regenerate` | SSE |
| POST | `/api/assistant/messages/:id/feedback` | `{ rating: "up" \| "down", comment? }` |

## Notifications (Phase 8)
| Method | Path |
|---|---|
| GET | `/api/notifications` (`?unread=true`) |
| PATCH | `/api/notifications/:id/read` |
| POST | `/api/notifications/read-all` |

## Activity (Phase 6: not built yet; activity appears on the dashboard, including `plan.*` and `approval.*` entries)
| GET | `/api/activity` | Audit log, `?actor=student\|agent\|system` |
|---|---|---|

## Settings & privacy (✅ implemented, Phase 3)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/settings` | `{ user }` (profile, time zone, preferences) |
| PATCH | `/api/settings` | (CSRF) Full settings object validated by `settingsSchema` (`packages/validation`): display name, IANA time zone, notification preferences, AI provider from an allowlist (`ollama` only for now). `400` with field details on invalid input. |
| GET | `/api/account/export` | JSON download of everything stored about the student (user, connection without tokens, courses, activity). Synchronous for now; moves to the worker when data volume warrants it. |
| DELETE | `/api/account` | (CSRF) `{ confirm: "<account email>" }`. Revokes Google access first, then deletes every document the student owns in every user-scoped collection, then the user. If Google can't be reached, or sign-in isn't configured while tokens exist: `502`, and nothing is deleted. `204` on success; cookies are cleared. |

## Internal: AI engine (not public; service token required)
| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/parse` | ✅ P5. Raw file bytes (any content type) → `{ status, kind, text, pages[{ page, char_start, char_end }], reason, truncated }`; status is processed, unsupported or failed; kind is pdf, docx, txt or unknown. `413` over 20 MB. Logs counts only. |
| POST | `/v1/analysis/run` | ✅ P5. `{ assignment_id, source_version_id, title, structured_due, sources[{ id, label, kind, text, pages }], unread_attachments[], model? }` → `AnalysisResult` (see `app/schemas/analysis.py`). Errors: `422` model_not_configured or model_not_installed; `503` llm_unavailable (retryable); `502` llm_bad_output (after one retry). Still a single call: a failed analysis is retried whole by the worker (see agent-workflows.md *Not in Phase 6*). |
| POST | `/v1/agent/plan/run` | ✅ P6. `{ thread_id, user_id, assignment_id, title, requirements[1..60]{ id, text, type }, existing_plan?: { tasks, done }, model? }` → `PlanRunResult` (`status` succeeded \| interrupted \| kept_existing, `tasks`, `approval`, `steps`, `notes`, `model`, `prompt_version`). Idempotent per thread: a new thread starts, an unfinished one continues from its checkpoint, a paused one returns its prompt again, a finished one returns its result. Errors: `404 thread_not_found` (unknown thread or another user's), `422` model not configured or installed, `503` llm_unavailable or checkpoint_store_unavailable, `502` bad model output. |
| POST | `/v1/agent/plan/resume` | ✅ P6. `{ thread_id, user_id, decision: "approved" \| "rejected" }` → `PlanRunResult`. `404 thread_not_found`; `409 nothing_to_resume` when the thread isn't paused. |
| GET | `/v1/models` | ✅ P5. Installed Ollama models and the configured default, or `{ available: false }`. |
| POST | `/v1/embed/document` | Chunk and embed into the vector store |
| POST | `/v1/assistant/answer` | Stream a RAG answer |
| GET | `/v1/health` | Health |
