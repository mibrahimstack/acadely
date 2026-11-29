# Acadely — Google Integration

Status: **Phase 0 research**. Scope requirements below were read from the official Google Classroom REST reference on **2026-11-30** and must be re-checked before the OAuth consent screen is submitted for verification.

## 1. OAuth 2.0 flow
- **Client type:** Web application (confidential client), using the authorization-code flow.
- **Security parameters:** `state` (CSRF, single use), PKCE `S256`, OIDC `nonce`, and `access_type=offline` to obtain a refresh token. `include_granted_scopes=true` enables incremental authorization. `prompt=consent` is sent only when a refresh token is needed and missing.
- **Granted scopes:** the token response's `scope` field is the source of truth. Users can deselect scopes on the consent screen, and the app degrades feature by feature.
- **Revocation:** `POST https://oauth2.googleapis.com/revoke` on disconnect and on account deletion.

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

### 2.3 Attachments (Drive) — optional, incremental
Classroom attachments are Drive files. Reading their content requires Drive access.
- **Chosen: `drive.file`** combined with the **Google Picker**. The student explicitly picks the attachment files to share with Acadely, and access is limited to those files. Google recommends this non-sensitive scope.
- **Rejected: `drive.readonly`.** It is a *restricted* scope covering the whole Drive, which is far broader than needed and triggers a security assessment.
- Consequence: an attachment the student has not shared is shown as **"Not accessible — share this file to include it in analysis"**. Its content is never guessed from the title. Whether `drive.file` plus Picker can open files owned by the teacher and shared through Classroom is **unverified** and is tested in Phase 3. Fallback: the student uploads the file manually.

### 2.4 Gmail — optional, separate, off by default
- The narrowest scope that allows reading message bodies is `gmail.readonly`, which Google classifies as **restricted**. `gmail.metadata` is also restricted and exposes no bodies.
- Restricted-scope data stored on or transmitted through our server requires **Google verification and an annual third-party security assessment (CASA)** in production. Apps left in "Testing" publishing status are limited to listed test users (up to 100) and are not subject to verification. See Google's restricted-scope verification docs.
- **Plan:** Gmail ships as an opt-in feature. It works for test users in development. Production availability depends on completing verification, which is documented as a deployment prerequisite and not assumed.
- Server-side Gmail queries are narrow (for example, from domains the student marks as their institution, or a label the student chooses). Only matched messages are stored, and only as evidence excerpts. Full mailboxes are never stored.

### 2.5 Push notifications (future)
`registrations.create` requires `classroom.push-notifications`. Feed types: `DOMAIN_ROSTER_CHANGES`, `COURSE_ROSTER_CHANGES`, `COURSE_WORK_CHANGES` (per course). Delivery goes to a Cloud Pub/Sub topic, and `classroom-notifications@system.gserviceaccount.com` must be granted publish permission. **Not implemented in v1.** Periodic sync is the source of truth, and push would only trigger earlier syncs.

## 3. Verification status of scopes
Classroom scopes are expected to be **sensitive**. Production use beyond test users requires OAuth app verification (brand, privacy policy, demo video), but no CASA. This is to be confirmed in the Cloud Console scope picker in Phase 3.

**Institutional restriction:** Google Workspace for Education administrators can block or limit third-party app access to Classroom data. A student at such an institution will get access-denied errors. Acadely must show that clearly and not retry indefinitely.

## 4. Manual Google Cloud setup (to be completed by the developer in Phase 3)
1. Create a Google Cloud project.
2. Enable **Google Classroom API**, and **Google Drive API** and **Google Picker API** for attachments. Enable **Gmail API** only if the Gmail feature is being developed.
3. Configure the OAuth consent screen: External, publishing status *Testing*, and add your student Google account as a test user.
4. Create OAuth client credentials of type *Web application*.
   - Authorized redirect URI (local): `http://localhost:3000/api/auth/google/callback`
5. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local`. Never commit them.
6. For the Picker, create an API key restricted to the Picker API and to the `http://localhost:3000` referrer.

## 5. Sync strategy
- Default interval: every 30 minutes per connected account (configurable), plus on demand from the UI.
- Quotas: requests are paginated with `pageSize`, retries use exponential backoff with jitter on `429`/`5xx`, and `403 PERMISSION_DENIED` is not retried and is surfaced.
- Deleted or hidden coursework: absence from a *complete*, successful listing marks the item `unavailable`. A failed or partial listing never marks anything unavailable.
