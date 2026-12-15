# Acadely — Database Design (MongoDB)

Status: **Phase 0 design**. The JSON-Schema validators, indexes and repository code arrive in Phase 1 (`packages/database`).

## Conventions
- `_id`: `ObjectId`. Foreign keys are `ObjectId` fields named `<entity>Id`.
- **Every user-owned document has `userId`.** Every repository method takes `userId` as a required argument and adds it to the filter. No method queries user data without it. This is the data-isolation rule.
- Timestamps are BSON `Date` (UTC instants). A calendar date without a time is stored as a string `YYYY-MM-DD` in a field explicitly named `...Date`, never as a `Date`, so no time is invented.
- Collections use `$jsonSchema` validators with `validationLevel: "strict"` and `validationAction: "error"`.
- Enums are lowercase snake_case strings.
- Pagination is cursor-based on `(sortKey, _id)`. Skip/limit is not used for large lists.

## Collections

The collections from the project brief are kept. The **additional** collections marked ➕ are needed to meet requirements the brief states elsewhere: sessions, OAuth state, versioning, conflicts, approvals, chat history and sync history.

### users
| Field | Type | Notes |
|---|---|---|
| name, email, profileImage | string | From the Google ID token. `email` is unique. |
| timezone | string (IANA)? | Set when the student saves Settings. `null` until then; pages use the browser's zone from a cookie. Never guessed server-side. |
| gmail | object? | *(✅ P9)* `{ enabled, domains[] (≤ 5, lower-case), lookbackDays: 30, updatedAt, lastScan: { at, status: succeeded\|failed\|skipped, errorCategory, counts } \| null }`. Absent until the student saves the Gmail card. |
| detectedTimezone | string (IANA)? | *(✅ P8)* The zone the browser last reported (`POST /api/settings/detected-timezone`). Background jobs use `timezone ?? detectedTimezone`; with neither, date-only reminders and the daily summary wait. |
| preferences | object | `{ notifications: {...}, ai: { provider, model }, demoMode: false, theme }` |
| createdAt, updatedAt | Date | |
| deletedAt | Date? | Soft-delete marker while the secure-deletion job runs. |

Indexes: `{ email: 1 }` unique.

### ➕ sessions *(✅ P3)*
`userId`, `sessionHash` (SHA-256 of the cookie value; the raw value is never stored), `createdAt`, `lastSeenAt` (updated at most every 5 min), `expiresAt` (sliding: min(lastSeen + 7 d, absolute)), `absoluteExpiresAt` (created + 30 d), `userAgent` (truncated to 200 chars).
Indexes: `{ sessionHash: 1 }` unique; `{ expiresAt: 1 }` TTL. Expiry is also checked on every lookup.

### ➕ oauthStates *(✅ P3)*
`stateHash`, `browserBindingHash`, `codeVerifierEnc` (AES-GCM), `nonce`, `purpose` (`signin` | `reconnect` | `connect_gmail` *(P9)*; `connect_drive` later), `userId` (for reconnect and connect_gmail: the callback must return the same user), `returnTo`, `createdAt`.
Indexes: `{ stateHash: 1 }` unique; `{ createdAt: 1 }` TTL 600 s. Consumed with `findOneAndDelete` (single use, even when the binding check then fails), and the 10-minute age is checked explicitly.

### connectedAccounts
| Field | Type | Notes |
|---|---|---|
| userId | ObjectId | |
| provider | `google` | Future values: `moodle`, `canvas` |
| providerAccountId | string | Google `sub` |
| encryptedAccessToken, encryptedRefreshToken | object `{ v, iv, tag, ct }` | AES-256-GCM with key version `v`. **Never projected into API responses.** |
| grantedScopes | string[] | The scopes **actually granted**, as returned by Google |
| expiresAt | Date | Access-token expiry |
| connectionStatus | `active` \| `needs_reauth` \| `revoked` \| `error` | |
| features | `{ classroom: bool, gmail: bool, drive: bool }` | Derived from grantedScopes |
| lastErrorCategory | string? | Sanitized category only |

Indexes: `{ provider: 1, providerAccountId: 1 }` unique; `{ userId: 1 }`.

### courses
`userId`, `connectedAccountId`, `provider`, `providerCourseId`, `name`, `section`, `description`, `teacherInformation` (`[{ name, providerUserId }]`, only when the API returns it), `sourceUrl` (Classroom `alternateLink`), `courseState`, `raw`, `lastSyncedAt`, `sourceStatus` (`available` \| `unavailable`).
Indexes: `{ userId: 1, provider: 1, providerCourseId: 1 }` unique.

### assignments *(✅ P4: implemented as below, plus `connectedAccountId`, `providerCourseId`, `materials`, `contentHash`, `submission` snapshot, `firstSeenAt`, `lastSyncedAt`; see `packages/database/src/types.ts`)*
| Field | Type | Notes |
|---|---|---|
| userId, courseId | ObjectId | |
| provider, providerAssignmentId | string | Classroom `courseWork.id` |
| sourceType | `coursework` \| `announcement` \| `email` \| `manual` | |
| title | string | Copied verbatim from source |
| originalDescription | string? | Verbatim. **Never overwritten by AI output.** |
| due | object? | `{ date: "YYYY-MM-DD", time: "HH:MM:SS"?, timezone: "UTC", instant: Date?, origin: "classroom_structured" \| "text_extracted" \| "student_provided" }`. `null` when the source has no due date. |
| sourceMetadata | object | `{ sourceUrl, providerUpdateTime, providerCreateTime, workType, maxPoints, state }` |
| sourceVersion | int | Increments when the content hash changes |
| currentSourceVersionId | ObjectId | → sourceVersions |
| status | `not_started` \| `in_progress` \| `completed_by_student` \| `turned_in` \| `returned` | Student or submission status. `turned_in`/`returned` come only from Classroom `studentSubmissions`. |
| verificationStatus | `pending` \| `analyzed` \| `needs_clarification` \| `conflict` \| `no_instructions` \| `validation_failed` | |
| sourceStatus | `available` \| `unavailable` | Coursework missing from Classroom is marked `unavailable`, not deleted. |
| createdAt, updatedAt | Date | |

Indexes: `{ userId: 1, provider: 1, providerAssignmentId: 1 }` unique (dedupe); `{ userId: 1, "due.instant": 1 }`; `{ userId: 1, courseId: 1, status: 1 }`; text index on `title`.

> **Classroom due-time note (verified 2026-11-30, `CourseWork` reference):** `dueDate` and `dueTime` are in UTC. The documentation states that when `dueTime` is unset on work that has a `dueDate`, it is set to 23:59. We store exactly what the API returns and render it converted to the user's timezone with the UTC original available. We never synthesize a time ourselves.

### ➕ sourceVersions *(✅ P4)*
Immutable snapshot of every distinct source payload: `userId`, `entityType` ("assignment"), `entityId`, `version`, `contentHash`, `content` (the normalized fields the hash covers), `raw` (the provider payload exactly as retrieved, never modified), `retrievedAt`, `providerUpdatedAt`, `diff` (`[{ field, before, after }]` vs. the previous version; null for v1).
Indexes: `{ entityId: 1, version: 1 }` unique; `{ entityId: 1, contentHash: 1 }`.

**Change detection** (`syncCourseAssignments`):
- **Hash:** `contentHash = SHA-256(canonical JSON of { title, description, due, materials, maxPoints, workType, state })`. Keys are sorted, so key order never matters, and `updateTime` is excluded, so re-saves without changes create nothing.
- **New item** → assignment + v1 ("detected").
- **Hash changed** → new version with diff ("updated"; plus "deadline_changed" with before and after). `verificationStatus` resets to `pending` (the old analysis no longer applies).
- **Same hash** → only submission status and `lastSyncedAt` refresh.
- **Missing from a complete listing** → `sourceStatus: "unavailable"` ("removed"), never deleted. Reappearing → "restored".
- **Duplicate ids** in one listing are counted and stored once.
- **Concurrency:** the unique `(userId, provider, providerAssignmentId)` index, the unique `(entityId, version)` index, and an optimistic `sourceVersion` check on update. A lost race is skipped, so a version is never written twice or skipped (tested with parallel syncs).

### assignmentRequirements *(✅ P5: method `llm_quoted`, status verified or rejected; also `order`, `rejectionReason`, `createdAt`)*
`assignmentId`, `userId`, `analysisId`, `requirementText` (normalized wording), `requirementType` (`deliverable` \| `format` \| `constraint` \| `grading_criterion` \| `deadline` \| `language` \| `resource` \| `other`), `sourceEvidenceId`, `extractionMethod` (`structured_field` \| `llm_quoted` \| `student_clarification`), `verificationStatus` (`verified` \| `unverified` \| `rejected` \| `needs_clarification`), `isOptionalSuggestion: false`.
Indexes: `{ assignmentId: 1, analysisId: 1 }`.

### sourceEvidence *(✅ P5: also `assignmentId`, `analysisId`, `sourceLabel`; `sourceId` is `"description"` or a document id; index `{ analysisId: 1 }` added)*
| Field | Notes |
|---|---|
| userId, sourceType (`coursework_description` \| `attachment` \| `announcement` \| `email` \| `material` \| `student_clarification`), sourceId | |
| sourceVersionId | Which immutable snapshot this span belongs to |
| sourceUrl | |
| originalText | **The exact quoted span** |
| charStart, charEnd | Offsets into the stored extracted text of that source version |
| pageNumber, section | When the parser provides them |
| retrievedAt, contentHash | Hash of the full source text the offsets refer to |

Indexes: `{ userId: 1, sourceId: 1 }`.

### ➕ assignmentAnalyses *(✅ P5)*
One per analysis run: `assignmentId`, `userId`, `sourceVersionId` and `sourceVersion` (the version it read), `trigger` (student or sync), `runStatus` (queued, running, completed, failed), `active: true` only while queued or running, `outcome` (analyzed, needs_clarification, no_instructions, validation_failed), `model` (Ollama tag), `promptVersion`, `sources[]` (`{ sourceId, sourceType, label, contentHash, chars }`: exactly what was read), `unreadAttachments[]`, `ambiguities[]` (`{ question, evidenceId }`), `deadlineEvidenceIds[]`, `missingFields[]`, `validation[]` (`{ name, status, detail }`), `injectionFindings[]`, `proposedCount`, `rejectedCount`, `durationMs`, `errorCategory` (category only), `createdAt`, `startedAt`, `finishedAt`.
Indexes: `{ assignmentId: 1, createdAt: -1 }`; `{ userId: 1, assignmentId: 1, runStatus: 1 }`; `{ assignmentId: 1 }` **unique, partial on `active: true`**, so a second request while one runs returns the same run instead of starting another.

### ➕ conflicts *(✅ P9: email vs. Classroom due dates)*
`userId`, `assignmentId`, `field: "due"`, `claimId` (the email claim), `classroomDue` (Classroom's value when found, or null), `classroomDueKey` (`none`, the instant, or `date-YYYY-MM-DD`), `emailDate` (YYYY-MM-DD), `status` (`open` \| `resolved` \| `superseded`), `resolution` (`{ choice: classroom|email, resolvedBy: "student", resolvedAt }` or null), `createdAt`, `updatedAt`. Superseded conflicts are kept, never deleted, until the student deletes email data.
Indexes: `{ userId: 1, claimId: 1, classroomDueKey: 1 }` unique, partial where `claimId` exists (one conflict per claim and Classroom value, however many scans run).

### ➕ emailMessages *(✅ P9)*
One per Gmail message processed: `userId`, `provider: "gmail"`, `providerMessageId`, `threadId`, `receivedAt`, `senderAddress`, `subject` (**only** when a deadline was found, else null), `outcome` (`deadline_found` \| `no_deadline` \| `no_date` \| `sender_mismatch`), `claimCount`, `model`, `promptVersion`, `processedAt`. Never the body.
Indexes: `{ userId: 1, providerMessageId: 1 }` unique (a message is processed once).

### ➕ deadlineClaims *(✅ P9)*
A verified deadline stated in an email: `userId`, `assignmentId`, `emailMessageId`, `providerMessageId`, `senderAddress`, `receivedAt`, `assignmentQuote` (the assignment's name as written in the email), `deadlineQuote` (the sentence with the date), `date` (YYYY-MM-DD), `createdAt`.
Indexes: `{ userId: 1, emailMessageId: 1, assignmentId: 1 }` unique; `{ userId: 1, assignmentId: 1, receivedAt: -1 }` (newest claim per assignment).

`assignments.studentDue` *(✅ P9)*: `{ due (date-only, origin student_provided), conflictId, classroomDueKey } | null`, set when the student chooses an email's date. Effective deadline = `studentDue.due` while `classroomDueKey` equals the assignment's current Classroom due key, else Classroom's (`effectiveDue` in `packages/database`).

### agentTasks *(✅ P6)*
`userId`, `assignmentId`, `executionId` (the run that wrote it), `analysisId` (the analysis it was planned from), `planVersion`, `order`, `title`, `requirementIds` (verified requirements it works toward), `dependsOn` (earlier task ids only, so no cycles), `taskType` (`required`: cites at least one verified requirement; `suggestion`: labelled optional), `origin` (`model` \| `coverage`: added by code for a requirement the model left out), `generatedBy` (`agent`), `status` (`todo` \| `in_progress` \| `done` \| `skipped`), `createdAt`, `updatedAt`, `completedAt`.
Only the latest `planVersion` per assignment is kept. **No `description` and no `estimate`:** the agent doesn't write prose about the work, and a duration from a small local model would be a guess.
Indexes: `{ userId: 1, assignmentId: 1, status: 1 }`; `{ assignmentId: 1, planVersion: -1, order: 1 }`; `{ executionId: 1 }`.

### documents *(✅ P5 uploads: no `storageLocation`, because the original file isn't kept (docs/security.md §5); `fileType` is pdf, docx or txt detected from the bytes; plus `truncated`; unreadable files are refused, not stored)*
`userId`, `assignmentId?`, `courseId?`, `origin` (`upload` \| `drive`), `driveFileId?` (Drive picks only; picking the file again replaces its copy), `fileName`, `fileType` (verified MIME type), `sizeBytes`, `sha256`, `storageLocation` (local disk/object-store key; never public), `extractedText`, `pages` (`[{ page, charStart, charEnd }]`), `processingStatus` (`pending` \| `processed` \| `unsupported` \| `inaccessible` \| `failed`), `processingError?`, `version`, `embeddedAt?`.
Indexes: `{ userId: 1, assignmentId: 1 }`; `{ userId: 1, sha256: 1 }`.

### ➕ coursePosts *(✅ P7)*
Classroom course materials (`kind: "material"`) and announcements (`kind: "announcement"`) as returned by the API: `userId`, `connectedAccountId`, `courseId`, `provider`, `providerPostId`, `title` (materials only), `text` (description or announcement text, null when empty), `materials[]` (attachment references only; Drive files are not fetched), `sourceUrl`, `providerCreatedAt`, `providerUpdatedAt`, `contentHash`, `sourceStatus`, `lastSyncedAt`, `createdAt`, `updatedAt`. A post missing from a complete listing is marked `unavailable`, not deleted.
Indexes: unique `{ userId, courseId, kind, providerPostId }`; `{ userId, courseId, sourceStatus }`.

### ➕ documentChunks *(✅ P7: chunks any source, not only documents)*
`userId`, `courseId?`, `assignmentId?`, `sourceType` (`assignment` \| `course_post` \| `document`), `sourceId`, `sourceHash`, `label`, `chunkIndex`, `text`, `charStart`, `charEnd` (offsets into the indexed source text; `text` is exactly that slice), `page?`, `embeddingModel`, `createdAt`. The Qdrant point id is derived from (`sourceType`, `sourceId`, `chunkIndex`), so these records are enough to rebuild the index. `sourceHash` and `embeddingModel` let the index job skip sources that haven't changed.
Indexes: unique `{ sourceType, sourceId, chunkIndex }`; `{ userId, courseId }`. The Phase 1 index `document_chunk_unique` is dropped by `ensureDatabase`.

### notifications *(✅ P8)*
`userId`, `type` (`deadline_reminder` \| `deadline_changed` \| `assignment_detected` \| `daily_summary`), `title`, `message` (written once, in the student's zone at creation), `relatedEntityId` (the assignment, or null), `idempotencyKey`, `channels` (`[{ channel: "in_app", status: "delivered", sentAt }]`; browser pop-ups are shown by the open tab and not recorded), `readAt`, `createdAt`.
Indexes: `{ userId: 1, idempotencyKey: 1 }` unique (duplicate prevention); `{ userId: 1, readAt: 1, createdAt: -1 }`.

| Type | Key | So that |
|---|---|---|
| review_required *(P9)* | `deadline_conflict:{conflictId}` | One alert per conflict that needs a decision |
| deadline_reminder | `deadline_reminder:{assignmentId}:{instant or date-YYYY-MM-DD}:{lead}h` | A moved deadline (or a new lead time) gets its own reminder; the same one never repeats |
| deadline_changed | `deadline_changed:{assignmentId}:v{sourceVersion}` | One alert per recorded change |
| assignment_detected | `assignment_detected:{assignmentId}` | Once per assignment |
| daily_summary | `daily_summary:{local YYYY-MM-DD}` | Once per day in the student's zone |

`sourceVersions` gained `{ userId: 1, retrievedAt: -1 }` for the scan's "recent deadline changes" query.

### agentExecutions *(✅ P6)*
`userId`, `workflowId` (`plan_assignment`), `threadId` (the LangGraph thread: the document's own `_id` in hex), `assignmentId`, `analysisId`, `trigger` (`student`), `executionStatus` (`queued` \| `running` \| `interrupted` \| `succeeded` \| `failed` \| `cancelled`), `active` (`true` while queued, running or waiting for approval; unset after), `outcome` (`created` \| `replaced` \| `kept_existing` \| null), `attempt`, `steps` (`[{ node, summary, ms }]`, as reported by the engine, with no assignment text), `notes` (validation corrections), `model`, `promptVersion`, `errorCategory`, `startedAt`, `updatedAt`, `completedAt`.
Indexes: `{ userId: 1, startedAt: -1 }`; `{ threadId: 1 }`; `{ assignmentId: 1, startedAt: -1 }`; `{ assignmentId: 1 }` unique where `active: true` (one active run per assignment).

### ➕ approvalRequests *(✅ P6)*
`userId`, `executionId`, `assignmentId`, `action` (`replace_plan`: the only gated action in v1; no external action exists), `payloadPreview` (`{ message, done, total, newTasks }`), `status` (`pending` \| `approved` \| `rejected` \| `expired`), `createdAt`, `decidedAt`.
Indexes: `{ userId: 1, status: 1 }`; `{ executionId: 1 }` unique (one request per run).

### ➕ syncRuns *(✅ P3: `scope: "courses"`, `trigger: signin|student|schedule`)*
`userId`, `connectedAccountId`, `provider`, `startedAt`, `finishedAt`, `status`, `counts` (`{ courses, created, updated, unavailable, unchanged }`), `errorCategory?`. TTL 90 days.

### ➕ conversations / messages *(✅ P7)*
`conversations`: `userId`, `courseId?` (search scope), `title` (the first question, shortened), `createdAt`, `updatedAt`. Indexes `{ userId, createdAt: -1 }`, `{ userId, updatedAt: -1 }`.
`messages`: `userId`, `conversationId`, `role` (`student` \| `assistant`), `text`, `status` (assistant only: `answered` \| `not_in_materials` \| `failed`), `segments` (`[{ text, citations: [{ sourceType, sourceId, chunkIndex, label, quote, charStart, charEnd, page, courseId, assignmentId }] }]`; only verified citations are stored), `error?` (category), `model`, `embeddingModel`, `promptVersion`, `durationMs`, `createdAt`. Index `{ conversationId, createdAt }`. At most 200 messages per conversation. Not built: `feedback`, general-knowledge segments.

### auditLogs
`userId`, `action`, `actor` (`student` \| `agent` \| `system`), `relatedEntityId`, `timestamp`, `metadata` (never tokens, never email bodies).
Indexes: `{ userId: 1, timestamp: -1 }`. Retention: 1 year (TTL).

### LangGraph checkpoints
Managed by `langgraph-checkpoint-mongodb` 0.5.1 in its own collections, `checkpoints` and `checkpoint_writes` (the package defaults, confirmed in Phase 6). Documents are keyed by `thread_id` (= the `agentExecutions` id); every graph state also stores `user_id`, and the engine refuses a thread whose `user_id` differs from the caller's. Account deletion finds the student's thread ids through `agentExecutions` and deletes both collections' documents for them first.

## Relationships
```mermaid
erDiagram
  users ||--o{ connectedAccounts : has
  users ||--o{ courses : has
  courses ||--o{ assignments : contains
  assignments ||--o{ sourceVersions : "versioned by"
  assignments ||--o{ assignmentAnalyses : "analyzed in"
  assignmentAnalyses ||--o{ assignmentRequirements : yields
  assignmentRequirements }o--|| sourceEvidence : "backed by"
  assignments ||--o{ agentTasks : "planned into"
  assignments ||--o{ documents : attaches
  documents ||--o{ documentChunks : "split into"
  assignments ||--o{ documentChunks : "split into"
  coursePosts ||--o{ documentChunks : "split into"
  courses ||--o{ coursePosts : has
  users ||--o{ conversations : has
  conversations ||--o{ messages : contains
  assignments ||--o{ conflicts : "may have"
  users ||--o{ agentExecutions : runs
  agentExecutions ||--o{ approvalRequests : "may request"
  users ||--o{ notifications : receives
  users ||--o{ auditLogs : "recorded in"
```

## Retention and deletion
- **Account deletion** runs in this order: revoke Google tokens, delete Qdrant vectors by `userId` filter, delete stored files, delete all collections by `userId` (including LangGraph threads), then delete `users`. A deletion audit record without personal data is kept.
- **Disconnect Google** revokes the token, deletes the encrypted tokens and sets `connectionStatus: "revoked"`. Academic data is kept until the user deletes it, and the UI says so.
- **Data export:** a JSON bundle of all user-owned collections, excluding token material.
