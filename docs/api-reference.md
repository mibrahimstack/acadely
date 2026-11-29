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

## Authentication (Phase 3)
| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/auth/google` | `?intent=signin\|connect_gmail\|connect_drive` | `302` to Google. Sets a pre-auth cookie. |
| GET | `/api/auth/google/callback` | `?code&state` (or `?error`) | `302` to `/dashboard` (or `/signin?error=<category>`) |
| POST | `/api/auth/logout` | — | `204`. Deletes the session. |
| POST | `/api/auth/disconnect` | `{ provider: "google", feature?: "gmail" \| "drive" \| "all" }` | `200 { connection }`. Revokes tokens with Google. |
| GET | `/api/auth/session` | — | `200 { user: { id, name, email, image, timezone }, connections: [{ provider, status, features, grantedScopes }] }`. Token fields are never included. |

## Courses (Phase 3–4)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/courses` | `?status=available\|unavailable` → `{ items: Course[], nextCursor }` |
| GET | `/api/courses/:id` | `Course` with `{ assignmentCounts, materialCount, lastSyncedAt }` |
| POST | `/api/courses/sync` | `202 { syncRunId }`. `409` if a sync is already running. |

## Assignments (Phase 4–5)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/assignments` | Filters: `courseId`, `status`, `verificationStatus`, `dueFrom`, `dueTo`, `overdue=true`, `q`. Sort: `due`, `updated`, `title`. |
| GET | `/api/assignments/:id` | Assignment + `originalDescription` + `sourceMetadata` + `currentSourceVersion` + open `conflicts` |
| GET | `/api/assignments/:id/versions` | Source version history with field diffs |
| POST | `/api/assignments/sync` | Alias of the course sync; `202` |
| GET | `/api/assignments/:id/analysis` | Latest `AssignmentAnalysis` with requirements and evidence spans, or `404` if none |
| POST | `/api/assignments/:id/analyze` | `202 { executionId }`. Idempotent per source version: returns the existing execution if one is already running or finished for that version, unless `{ force: true }`. |
| POST | `/api/assignments/:id/clarifications` | `{ field, value, note }` → stored as `student_clarification` evidence |
| POST | `/api/conflicts/:id/resolve` | `{ candidateIndex } \| { customValue }` |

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

## Agent (Phase 6)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/agent/run` | `{ workflow: "analyze_assignment" \| "plan_assignment", assignmentId }` → `202 { executionId }` |
| GET | `/api/agent/executions` | `?status=` → list |
| GET | `/api/agent/executions/:id` | Steps, current node, sanitized errors |
| POST | `/api/agent/executions/:id/resume` | `{ approvalId?, decision?: "approve" \| "reject", input? }`. Resumes an interrupted or failed run from its last checkpoint. |
| GET | `/api/approvals` | Pending approval requests |

## Tasks (Phase 6)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/tasks` | `?assignmentId&status` |
| PATCH | `/api/tasks/:id` | `{ status?, title?, description? }`. Student edits are recorded with `actor: "student"`. |
| POST | `/api/tasks/:id/complete` | Sets `done` and `completedAt` |

## Documents (Phase 5, 7)
| Method | Path | Notes |
|---|---|---|
| POST | `/api/documents/upload` | multipart `file`, `assignmentId?`, `courseId?`. Max 20 MB. Allowed types: PDF, DOCX, TXT, verified by magic bytes and not by extension. Returns `201 Document`. |
| GET | `/api/documents/:id` | Metadata + processing status (extracted text via `?include=text`) |
| POST | `/api/documents/:id/process` | `202`. (Re)extract text and embed. |
| DELETE | `/api/documents/:id` | Deletes the file, chunks and vectors |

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

## Activity (Phase 6)
| GET | `/api/activity` | Audit log, `?actor=student\|agent\|system` |
|---|---|---|

## Settings & privacy (Phase 2–3, 10)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/settings` | Profile, timezone, preferences |
| PATCH | `/api/settings` | Partial update. Validated IANA timezone and model provider from an allowlist. |
| POST | `/api/settings/export` | `202`. The JSON export is prepared by the worker, then downloaded via a one-time link. |
| DELETE | `/api/account` | Requires `{ confirm: "<user email>" }`. Runs secure deletion (see database.md). |

## Internal: AI engine (not public; service token required)
| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/parse` | File bytes → `{ text, pages[], status }` |
| POST | `/v1/analysis/run` | Start or resume an analysis graph for `{ userId, assignmentId, sourceVersionId, sources[] }` |
| POST | `/v1/embed/document` | Chunk and embed into the vector store |
| POST | `/v1/assistant/answer` | Stream a RAG answer |
| GET | `/v1/health` | Health |
