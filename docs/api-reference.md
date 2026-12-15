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
| GET | `/api/auth/google` | `?intent=signin\|reconnect\|connect_gmail&returnTo=/app/...` | `307` to Google. Sets the `acadely_oauth` browser-binding cookie (HttpOnly, 10 min, path `/api/auth`). Not configured → `307 /signin?error=not_configured`. Rate limited per IP (20/min). `returnTo` must start with `/app/` (no open redirects). |
| GET | `/api/auth/google/callback` | `?code&state` (or `?error`) | Success: `307` to `returnTo`, setting `acadely_session` (HttpOnly) and `acadely_csrf`. Failure: `307 /signin?error=<code>`, where `<code>` is a Google error category or `state_invalid`, `email_unverified`, `account_mismatch`, `account_conflict`, `not_configured`, `too_many_requests`. |
| POST | `/api/auth/logout` | — (CSRF) | `204`. Deletes the server-side session. |
| POST | `/api/auth/disconnect` | — (CSRF) | `200 { connection, revokedAtGoogle }`. Revokes at Google, **then** deletes stored tokens. If Google is unreachable: `502`, and nothing is deleted. |
| GET | `/api/auth/session` | — | `200 { user: { id, name, email, image, timezone, preferences }, connection: { provider, email, status, capabilities, grantedScopes, lastErrorCategory, connectedAt } \| null }`. Token fields are never included. |

`intent=connect_gmail` *(✅ P9)* needs a session, asks for `gmail.readonly` with incremental authorization and returns to `/app/settings`; failures go to `/app/settings?gmailError=<code>#gmail` (the student stays signed in). After success a Gmail scan is queued. 

`GET /api/auth/google/drive?assignment=<id>` needs a session and opens Google's file picker for that assignment's Drive attachments (google-integration.md §2.3). Google returns to the shared callback with `picked_file_ids`; the callback reads the files and redirects to `/app/assignments/<id>?drive=<done|cancelled|nothing_picked|google_error|drive_api_disabled|engine_unavailable>` plus counts (`added`, `unchanged`, `unreadable`, `tooLarge`, `noAccess`, `limit`). Another student's or an unknown assignment redirects to `/app/assignments`. A state that isn't this browser's and this student's goes to `/signin?error=state_invalid` and nothing is read.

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
| GET | `/api/assignments/:id` | Assignment + `originalDescription` + `attachments`. `404` if unknown **or owned by another student** (no existence leak). `conflicts` *(P9)*: email/Classroom due-date conflicts, candidate 0 Classroom's value and candidate 1 the email's, each with its source and quote. `due` is the effective deadline (a date the student chose from an email, while it applies). |
| GET | `/api/assignments/:id/versions` | `{ items: [{ version, contentHash, retrievedAt, providerUpdatedAt, diff }] }`, newest first. The raw payload is omitted. |
| POST | `/api/assignments/sync` | Alias of `POST /api/courses/sync` (one sync covers courses and coursework). `202`. |
| GET | `/api/assignments/:id/analysis` | ✅ P5. `{ run, analysis, verificationStatus }`. `run`: the latest run `{ id, status, problem, createdAt, finishedAt }` with status queued, running, completed or failed (`problem` is a plain-language reason, never model output). `analysis`: the latest completed one (verified requirements with evidence, ambiguities, missing fields, checks, injection warning, `stale` when the assignment changed since), or `null`. The UI polls this while a run is active. |
| POST | `/api/assignments/:id/analyze` | ✅ P5. `202 { run, created }`. Idempotent: while a run is queued or running, the same run is returned (`created: false`). Rate limit 10/min. `502 UPSTREAM_ERROR` if the queue is down. |
| GET | `/api/assignments/:id/documents` | ✅ P5. `{ items: Attachment[] }`, files the student shared for this assignment. |
| POST | `/api/assignments/:id/documents` | ✅ P5. multipart `file`. PDF, DOCX or TXT detected from the bytes; ≤ 20 MB; ≤ 10 per assignment. `201 Attachment`. `409` duplicate or limit reached; `413` too large; `415` unreadable (reason in `message`, nothing saved); `502` AI engine unavailable (nothing saved). Rate limit 20/min. |
| POST | `/api/assignments/:id/clarifications` | Phase 5. `{ field, value, note }` → stored as `student_clarification` evidence. |
| POST | `/api/conflicts/:id/resolve` | ✅ P9. (CSRF) `{ choice: "classroom" \| "email" }` → `{ conflict: { id, status, choice } }`. `404` if unknown or another student's; `409 CONFLICT` if already decided, or if Classroom's due date changed since the conflict was found. Choosing `email` makes the email's date the working deadline while Classroom keeps the date compared; Classroom data is never changed. Audited (`conflict.resolved`). |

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
| — | Indexing | ✅ P7. No endpoint: after an upload or a deletion (and after every Classroom sync) the server queues an `index-sources` job on the `documents` queue, which indexes new or changed sources and removes passages of deleted ones. |

## Assistant (Phase 7)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/assistant/conversations` | ✅ P7. `{ conversations[{ id, title, courseId, updatedAt }] }`, most recent first. |
| POST | `/api/assistant/conversations` | ✅ P7. (CSRF, rate limit `assistant` 20/min) `{ question, courseId? }` → `201 { conversation, messages: [question, answer] }`. `courseId` limits the search to one of the student's courses (`404` otherwise). |
| GET | `/api/assistant/conversations/:id/messages` | ✅ P7. `{ conversation, messages[] }`, oldest first. `404` if unknown or another student's. |
| POST | `/api/assistant/conversations/:id/messages` | ✅ P7. (CSRF, rate limit) `{ question }` → `201 { messages: [question, answer] }`. Each question is answered on its own; earlier turns aren't sent to the model. `409` past 200 messages. |
| DELETE | `/api/assistant/conversations/:id` | ✅ P7. `204`; deletes its messages too. |

An answer message has `status` `answered`, `not_in_materials` (the fixed refusal text) or `failed` (engine unavailable or no model configured; `text` says which), and `segments[{ text, citations[{ sourceType, label, quote, page, href }] }]`. The response is plain JSON, not a stream: segments are released only after every quote has been checked against the source, so there is no unverified text to stream. Each citation is checked twice: by the engine (the quote occurs in the retrieved passage) and by the web server (the passage is stored for this student and the quote is exactly the source text at the cited offsets).

Not built in Phase 7: regenerate, feedback, and the opt-in "general knowledge" block from architecture.md §4.

## Notifications (✅ Phase 8)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/notifications` (`?unread=true`) | `{ notifications[], unread }`: the newest 50 and the total unread count. `Cache-Control: no-store`. |
| PATCH | `/api/notifications/:id/read` | (CSRF) `204`; `404` if unknown or another student's. Marking twice keeps the first read time. |
| POST | `/api/notifications/read-all` | (CSRF) `{ marked }` |
| POST | `/api/settings/detected-timezone` | (CSRF) `{ timezone }` (valid IANA zone) → `204`. Sent by the workspace once per tab session; doesn't change the zone chosen in Settings. |

Notifications are created only by the worker (`docs/architecture.md` §3.5); there is no endpoint that creates one. The menu polls `GET /api/notifications` every 60 s and on window focus.

## Gmail (✅ Phase 9, opt-in)
| Method | Path | Notes |
|---|---|---|
| PUT | `/api/gmail/settings` | (CSRF) `{ enabled, domains[] }`: up to 5 domains (lower-cased, a leading `@` dropped, duplicates removed); turning it on needs at least one. Turning on needs Google connected (`422 INTEGRATION_NOT_CONNECTED`) and Gmail granted (`422 SCOPE_NOT_GRANTED`). `200 { gmail }`; queues a scan when on. Audited (domain count only). |
| POST | `/api/gmail/scan` | (CSRF) `202 { queued: true }`, deduplicated per minute; `422` when checks are off. |
| DELETE | `/api/gmail/data` | (CSRF) Turns checks off; deletes email records, claims, email conflicts and deadlines chosen from email. `200 { deleted: { emailMessages, deadlineClaims, conflicts, chosenDeadlines } }`. Google's grant stays until Disconnect. |

## Activity (Phase 6: not built yet; activity appears on the dashboard, including `plan.*` and `approval.*` entries)
| GET | `/api/activity` | Audit log, `?actor=student\|agent\|system` |
|---|---|---|

## Settings & privacy (✅ implemented, Phase 3)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/settings` | `{ user }` (profile, time zone, preferences) |
| PATCH | `/api/settings` | (CSRF) Full settings object validated by `settingsSchema` (`packages/validation`): display name, IANA time zone, notification preferences, AI provider from an allowlist (`ollama` only for now). `400` with field details on invalid input. |
| GET | `/api/account/export` | JSON download of everything stored about the student (user, connection without tokens, courses, activity). Synchronous for now; moves to the worker when data volume warrants it. |
| DELETE | `/api/account` | (CSRF) `{ confirm: "<account email>" }`. Revokes Google access first, then removes the student's assistant vectors from Qdrant (if any were indexed; if the engine can't be reached: `502`, nothing deleted), then deletes every document the student owns in every user-scoped collection, then the user. If Google can't be reached, or sign-in isn't configured while tokens exist: `502`, and nothing is deleted. `204` on success; cookies are cleared. |

## Internal: AI engine (not public; service token required)
| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/parse` | ✅ P5. Raw file bytes (any content type) → `{ status, kind, text, pages[{ page, char_start, char_end }], reason, truncated }`; status is processed, unsupported or failed; kind is pdf, docx, txt or unknown. `413` over 20 MB. Logs counts only. |
| POST | `/v1/analysis/run` | ✅ P5. `{ assignment_id, source_version_id, title, structured_due, sources[{ id, label, kind, text, pages }], unread_attachments[], model? }` → `AnalysisResult` (see `app/schemas/analysis.py`). Errors: `422` model_not_configured or model_not_installed; `503` llm_unavailable (retryable); `502` llm_bad_output (after one retry). Still a single call: a failed analysis is retried whole by the worker (see agent-workflows.md *Not in Phase 6*). |
| POST | `/v1/agent/plan/run` | ✅ P6. `{ thread_id, user_id, assignment_id, title, requirements[1..60]{ id, text, type }, existing_plan?: { tasks, done }, model? }` → `PlanRunResult` (`status` succeeded \| interrupted \| kept_existing, `tasks`, `approval`, `steps`, `notes`, `model`, `prompt_version`). Idempotent per thread: a new thread starts, an unfinished one continues from its checkpoint, a paused one returns its prompt again, a finished one returns its result. Errors: `404 thread_not_found` (unknown thread or another user's), `422` model not configured or installed, `503` llm_unavailable or checkpoint_store_unavailable, `502` bad model output. |
| POST | `/v1/agent/plan/resume` | ✅ P6. `{ thread_id, user_id, decision: "approved" \| "rejected" }` → `PlanRunResult`. `404 thread_not_found`; `409 nothing_to_resume` when the thread isn't paused. |
| GET | `/v1/models` | ✅ P5. Installed Ollama models and the configured default, or `{ available: false }`. |
| GET | `/v1/index/info` | ✅ P7. `{ embedding_model }` (null when `EMBED_MODEL` isn't set). The worker re-indexes sources built with a different model. |
| POST | `/v1/index/source` | ✅ P7. `{ user_id, source_type, source_id, course_id?, assignment_id?, label, text, pages[] }` → `{ embedding_model, chunks[{ index, text, char_start, char_end, page }] }`. Chunks (≤ 1,000 characters, exact offsets), embeds and replaces the source's points in Qdrant. `422 embedding_model_not_configured`; `503` when Ollama or Qdrant is down. |
| POST | `/v1/index/delete` | ✅ P7. `{ user_id, source_id? }`: removes one source's points, or all of the user's (account deletion). |
| POST | `/v1/assistant/answer` | ✅ P7. `{ user_id, question, course_id?, k? }` → `{ status: answered \| not_in_materials, message, segments[{ text, citations[{ source_type, source_id, chunk_index, label, quote, char_start, char_end, page, course_id, assignment_id, score }] }], retrieved, rejected_citations, model, embedding_model, prompt_version, duration_ms }`. Every search is filtered by `user_id`. |
| GET | `/v1/health` | Health |
