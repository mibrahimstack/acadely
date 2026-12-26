# Acadely — Google Integration

Status: **Phase 3: implemented and verified against real Google on 2026-11-30** (university Google Workspace account, External app in Testing mode). Scope requirements were read from the official Google Classroom REST reference on **2026-11-30** and must be re-checked before the consent screen is submitted for verification.

## 1. OAuth 2.0 flow (implemented)
Code: `packages/google/src/oauth.ts` (Google calls), `apps/web/lib/server/auth-service.ts` (flow), `apps/web/app/api/auth/**` (routes).

1. **Start** (`GET /api/auth/google`). The server generates a random `state`, `nonce` and browser-binding value, and a PKCE pair. It stores `sha256(state)`, `sha256(binding)`, the nonce and the AES-GCM-encrypted PKCE verifier in `oauthStates` (TTL 10 min). It sets the binding in an HttpOnly cookie and redirects to Google with `access_type=offline`, `include_granted_scopes=true`, `prompt=select_account` (`consent select_account` when reconnecting), PKCE `S256` and the `nonce`.
2. **Callback** (`GET /api/auth/google/callback`). The server atomically consumes the state (single use), which must have been created in this browser (binding cookie) within 10 minutes. It exchanges the code with the PKCE verifier. It verifies the ID token (`google-auth-library` checks signature, `iss`, `aud` and `exp`; Acadely checks `nonce`) and requires `email_verified`. The identity key is the Google **`sub`**, never the email.
3. **Store:** tokens are encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEYS`, versioned keyring). **Granted scopes are taken from the token response**, since students can untick scopes; features are enabled per granted scope. Google sends a refresh token only on first consent, so a later sign-in without one keeps the stored token. If none was ever received, the account is marked `needs_reauth` (background sync is impossible).
4. **Session:** a 256-bit random token in `acadely_session` (HttpOnly, SameSite=Lax, Secure in production). Only its SHA-256 hash is stored. 7-day idle and 30-day absolute expiry. A CSRF double-submit cookie is set alongside it.
5. **Revocation:** `POST https://oauth2.googleapis.com/revoke` on disconnect and account deletion, done **before** local tokens are deleted. If Google is unreachable, nothing is deleted.

**Refusals:** an email already linked to a *different* Google account (`sub`) is refused (`account_conflict`) rather than linked by email, which would allow account takeover.

**Verified with real Google (2026-11-30):**
- Sign-in completed with state, PKCE `S256` and nonce, so **Google accepts PKCE** for this confidential web client.
- A refresh token was issued on first consent, and tokens were stored encrypted (checked: no plaintext token in MongoDB).
- The ID token carried `hd` (school account), which is stored as `hostedDomain`.
- Course sync on sign-in listed **34 active courses in 1.9 s**, all with `alternateLink`.
- **Scope alias:** after `classroom.coursework.me.readonly` was requested and granted, Google's token response returned **`classroom.student-submissions.me.readonly`** (the older name) instead. `classroomCapabilities()` treats it as equivalent; the regression test uses the exact scope string Google returned.

**Still unverified:** the refresh-token lifetime in Testing mode (commonly reported as 7 days for External apps). When it expires, sync gets `invalid_grant`, the account becomes `needs_reauth`, and the dashboard shows "Reconnect".

## 1a. Classroom sync (implemented, Phase 4)
`apps/worker/src/processors/classroom-sync.ts`, queue `sync`, job `sync-classroom` (the Phase 3 name `sync-courses` is still accepted).
Triggers: sign-in, "Sync now", and a **background schedule** (every `SYNC_INTERVAL_MINUTES`, default 30, for every active account with a refresh token). Deduplicated per user per minute.

1. **Token:** refresh if it expires within 2 minutes. Any Classroom 401 triggers one refresh and retry.
2. **Courses:** `courses.list?studentId=me&courseStates=ACTIVE`. A failure here fails the run. Courses missing from the complete listing → `unavailable`, and their assignments too.
3. **Coursework** (only if the coursework scope, or Google's alias for it, was granted). For each available course, 3 in parallel:
   - `courses/{id}/courseWork` (students see PUBLISHED only)
   - `courses/{id}/courseWork/-/studentSubmissions?userId=me` (all of the student's submissions in one call)
4. **Normalization** (`packages/google/src/normalize-coursework.ts`): `dueDate`/`dueTime` are UTC.
   - No `dueDate` → no deadline (never estimated).
   - `dueDate` without `dueTime` → date-only. Acadely doesn't add 23:59 itself.
   - Omitted fields inside `dueTime` are 0 (protobuf JSON), so `{hours: 17}` = 17:00.
   - Impossible dates → no deadline (kept in `raw`).
   - Zero or missing `maxPoints` = ungraded.
   - Attachments are summarized by kind (Drive, YouTube, link, form); their content is read in Phase 5.
4a. **Course posts (Phase 7)**, each only if its scope was granted: `courses/{id}/courseWorkMaterials` (list field `courseWorkMaterial`, PUBLISHED only for students) and `courses/{id}/announcements`. Stored in `coursePosts` with title (materials only), text, attachment references and the Classroom link; a post missing from a complete listing is marked `unavailable`. After the run the worker queues indexing for the assistant. Verified on real data (2026-12-09): 344 materials (24 with a description, 552 attachments) and 97 announcements, all with text. Most material content is therefore in Drive files, which aren't read (§2.3).
5. **Status:** `TURNED_IN` → turned in, `RETURNED` → returned. `NEW`, `CREATED` and `RECLAIMED_BY_STUDENT` don't override the student's own progress (un-submitting resets "turned in" to "not started").
6. **Versioning and change detection:** see [database.md](database.md) (assignments, sourceVersions).
7. **Failure isolation:**
   - One course failing (e.g. 403) → run `partial`, the others still sync, nothing in that course is marked removed.
   - Network, 429 or 5xx in any course → the run fails as retryable and BullMQ retries the whole job. This is safe because everything is idempotent.
   - `invalid_grant` → account `needs_reauth`.
8. **Audit:** one summary entry per run. Individual `assignment.deadline_changed`, `updated`, `removed`, `restored` (and `detected` after the first full sync), with field names and dates only, never assignment text.

**Verified with real Classroom data (2026-12-01):**
- **First full sync:** 34 courses, 109 assignments (23 courses had coursework), 10.4 s, triggered by the background schedule, no course errors.
- **Second sync:** 109 unchanged, **no new versions**, 9.3 s, so change detection produces no false edits.
- **Due dates:** 96 exact, 13 with none, 0 date-only. Google sent `dueTime` as `{hours, minutes}` (89) and `{hours}` only (7), which confirms the omitted-field rule. 84 deadlines were 18:59 UTC (11:59 PM in UTC+5).
- **Submissions:** 68 TURNED_IN, 29 RETURNED, 11 CREATED, 1 RECLAIMED_BY_STUDENT, mapped to 68 turned in, 29 returned, 12 not started.

## 2. Scopes

### 2.1 Sign-in (always)
`openid`, `email`, `profile`

### 2.2 Classroom (requested at connect time) — read-only, student-level
| Scope | Needed for (verified method requirements) |
|---|---|
| `classroom.courses.readonly` | `courses.list` (accepts `classroom.courses` or `.readonly`) |
| `classroom.coursework.me.readonly` | `courses.courseWork.list` and `courses.courseWork.studentSubmissions.list` (both accept `coursework.me[.readonly]` or `coursework.students[.readonly]`; the `.students` variants are teacher-oriented and **not** requested) |
| `classroom.courseworkmaterials.readonly` | `courses.courseWorkMaterials.list` |
| `classroom.announcements.readonly` | `courses.announcements.list` |

No teacher, roster-write or admin scopes are requested. Students can only see `PUBLISHED` coursework; `courseWorkStates` defaults to `PUBLISHED`.

Scope full URIs are prefixed with `https://www.googleapis.com/auth/`.

### 2.3 Attachments (Drive): picked by the student
Classroom attachments are Drive files. Reading their content requires Drive access.
- **Chosen: `drive.file`** with the **Google Picker**. The student picks the attachment files to share, and access is limited to those files. Google classifies this scope as non-sensitive.
- **Rejected: `drive.readonly`.** It is a *restricted* scope covering the whole Drive, which is far broader than needed and triggers a security assessment.
- **Rejected: the JavaScript picker.** It needs an API key and an OAuth token in the browser, and Google's scripts in our pages. Acadely never sends Google tokens to the browser.

**As built (2026-12-15):** the picker's OAuth-URL flow, from Google's [Picker for desktop and mobile apps](https://developers.google.com/workspace/drive/picker/guides/overview-desktop) guide. Google hosts both the consent screen and the picker.
1. **Add from Google Drive** on an assignment goes to `GET /api/auth/google/drive?assignment=<id>`, which stores a single-use state (with PKCE) and redirects to Google with `scope=drive.file`, `prompt=consent`, `trigger_onepick=true`, `allow_multiple=true` and `file_ids=<the assignment's Drive attachments>`. The guide says `drive.file` can't be combined with another scope here, so there is no ID token; the callback relies on the signed-in session, which must belong to the student who started.
2. Google returns `code` and `picked_file_ids` to the existing callback URL, so no new redirect URI is needed.
3. The server exchanges the code, reads each file (`files.get`, or `files.export` for Google Docs → Word and Sheets/Slides → PDF; at most 10 files of 20 MB), extracts the text like an upload, and forgets the token. It isn't revoked: revoking any token removes the student's whole grant, Classroom included.
4. Picking a file again replaces the earlier copy. Acadely doesn't notice when the teacher edits the file.

An attachment the student hasn't added is listed as not read, and its content is never guessed from the title. Uploading a copy always remains possible.

**Partly verified on real Google (one test user):** a Web application client with a `localhost` redirect is accepted: the picker opened, returned `code` and `picked_file_ids` to the callback, and the token exchange succeeded. The download then failed because the Google Drive API wasn't enabled in the Cloud project; Acadely reported that reason (`drive_api_disabled`) and stored nothing.

**Not yet verified on real Google:** a completed download, and so whether the picker grants access to files the teacher owns and shared through Classroom. Uploading a copy is the fallback and was used for the same assignment: the PDF was read and analyzed.

### 2.4 Gmail — optional, separate, off by default *(✅ Phase 9)*
- The narrowest scope that allows reading message bodies is `gmail.readonly`, which Google classifies as **restricted**. `gmail.metadata` is also restricted and exposes no bodies.
- Restricted-scope data stored on or transmitted through our server requires **Google verification and an annual third-party security assessment (CASA)** in production. Apps left in "Testing" publishing status are limited to listed test users (up to 100) and are not subject to verification. See Google's restricted-scope verification docs.
- **Plan:** Gmail ships as an opt-in feature. It works for test users in development. Production availability depends on completing verification, which is documented as a deployment prerequisite and not assumed.
- Server-side Gmail queries are narrow (for example, from domains the student marks as their institution, or a label the student chooses). Only matched messages are stored, and only as evidence excerpts. Full mailboxes are never stored.

**As built (Phase 9):**
- **Connecting** is a separate consent: **Settings → School email → Connect Gmail** goes to `GET /api/auth/google?intent=connect_gmail`, which asks for `openid email profile gmail.readonly` with `include_granted_scopes=true` (incremental authorization: earlier Classroom grants are kept) and `prompt=consent` (so the stored refresh token covers Gmail). Google must return the same account the student is signed in with (`account_mismatch` otherwise). A failure returns to Settings with the reason; the student stays signed in.
- **What is read:** `messages.list` with `q = newer_than:30d -from:me from:<domain>` (several domains: `{from:a from:b}`, braces meaning OR in Gmail search), at most 300 ids per scan; then `messages.get?format=full` for at most 20 messages not seen before per scan (the rest wait for the next scan). Gmail search only narrows the listing: the `From` address is parsed and its domain checked in code (the domain or a subdomain of it), because Google's documentation doesn't say how `from:` matches a bare domain. A message from another domain is recorded as `sender_mismatch` and never sent to the model.
- **Bodies:** the first inline `text/plain` part, else the first `text/html` part converted to text; attachments are skipped. `body.data` is decoded accepting both base64 alphabets (the docs say base64url; tests cover both).
- **What is stored** (`emailMessages`, `deadlineClaims`): message id, thread id, sender address, received time, the outcome, the model and prompt version; for a message with a verified deadline also its subject, the sentence that states the deadline and the name of the assignment as written in the email. **Bodies are never stored**, and nothing is stored for a message whose engine call failed, so it is retried.
- **Turning it off:** **Delete email data** (`DELETE /api/gmail/data`) turns checks off and deletes every email record, claim, email conflict and any deadline chosen from an email. Google's grant stays until **Disconnect** (which revokes the whole token) or the student removes Acadely in their Google account.
- **Verified on a real mailbox (2026-12-14, one test user, one school domain, local `granite4.2:3b`):** connect with incremental consent kept the Classroom grants and added `gmail.readonly`. The first scans failed with `permission_denied` because the Gmail API wasn't enabled in the Cloud project; the worker log now includes Google's reason (`googleReason: "SERVICE_DISABLED"`), which tells this apart from a missing scope or a school block. After enabling it: 5 messages listed, 5 read, 0 sender mismatches, 0 with a deadline, 0 claims, 0 conflicts. Stored records held no subject (none had a deadline) and no body. A second scan skipped all 5 as already processed (1.6 s). **Not yet seen on real mail:** a message that does state a deadline, so extraction and conflict creation on real email remain covered only by the synthetic evaluation and the integration tests.
- **Troubleshooting:** the worker logs `gmail scan finished` with `category` and, for Google errors, `googleReason`. `SERVICE_DISABLED` → enable the Gmail API in the project that owns the OAuth client (the client ID starts with that project's number); `ACCESS_TOKEN_SCOPE_INSUFFICIENT` → reconnect Gmail and tick the permission.

### 2.5 Push notifications (future)
`registrations.create` requires `classroom.push-notifications`. Feed types: `DOMAIN_ROSTER_CHANGES`, `COURSE_ROSTER_CHANGES`, `COURSE_WORK_CHANGES` (per course). Delivery goes to a Cloud Pub/Sub topic, and `classroom-notifications@system.gserviceaccount.com` must be granted publish permission. **Not implemented in v1.** Periodic sync is the source of truth, and push would only trigger earlier syncs.

## 3. Verification status of scopes
Classroom scopes are expected to be **sensitive**. Production use beyond test users requires OAuth app verification (brand, privacy policy, demo video), but no CASA. This is to be confirmed in the Cloud Console scope picker in Phase 3.

**Institutional restriction:** Google Workspace for Education administrators can block or limit third-party app access to Classroom data. A student at such an institution will get access-denied errors. Acadely must show that clearly and not retry indefinitely.

## 4. Manual Google Cloud setup (done once by the developer)
1. Create a Google Cloud project at https://console.cloud.google.com.
2. **APIs & Services → Library:** enable **Google Classroom API**. For **Add from Google Drive**, also enable **Google Picker API** and **Google Drive API**; without them students can still upload copies. Gmail API only for Phase 9.
   2a. **(Phase 9, optional)** Enable the **Gmail API**, then under **Google Auth Platform → Data access → Add or remove scopes** add `https://www.googleapis.com/auth/gmail.readonly` (it is listed as *restricted*). Keep the app in **Testing**: test users can use it without verification. Without the API enabled, scans fail with `permission_denied` and Settings says so.
3. **OAuth consent screen** (Google Auth Platform):
   - User type **External**, publishing status **Testing**.
   - Add your Google account under **Test users**. Only test users can sign in while in Testing.
   - Under **Data access**, add the scopes from §2.1–2.2: `openid`, `email`, `profile` and the four `classroom.*.readonly` scopes. For Drive attachments, also add `https://www.googleapis.com/auth/drive.file`.
4. **Credentials → Create credentials → OAuth client ID**, type **Web application**:
   - Authorized redirect URI: `http://localhost:3000/api/auth/google/callback`. It must equal `APP_URL` + `/api/auth/google/callback`, character for character.
5. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the repository-root **`.env`**, never in chat or commits. `TOKEN_ENCRYPTION_KEYS` must also be set; see `.env.example` for the generator command.
6. Restart `npm run dev:web` and `npm run dev:worker` so they read the new values. `/signin` then shows an active "Continue with Google" button.

**If sign-in fails:** `/signin?error=misconfigured` means the client ID, secret or redirect URI doesn't match. `access_denied` means consent was cancelled. `permission_denied` during sync means a scope was unticked or the school blocks third-party apps.

## 5. Sync strategy (see §1a for what is implemented)
- Default interval: every 30 minutes per connected account (configurable), plus on demand from the UI.
- Quotas: requests are paginated with `pageSize`, retries use exponential backoff with jitter on `429`/`5xx`, and `403 PERMISSION_DENIED` is not retried and is surfaced.
- Deleted or hidden coursework: absence from a *complete*, successful listing marks the item `unavailable`. A failed or partial listing never marks anything unavailable.
