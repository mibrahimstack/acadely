# Acadely — Test and security report (Phase 10)

Date: 2026-12-10. Machine: Windows 11, Intel x64 CPU, 8 GB RAM, no GPU; MongoDB, Redis and Qdrant in Docker Desktop; Ollama on the host. Every number below comes from a run on this date; commands are in [testing.md](testing.md#commands).

## Summary
- **No open critical or high findings.** Phase 10 found 8 issues (4 medium, 4 low); all are fixed and covered by tests (P10-8 on 2026-12-13). One low-severity residual risk is accepted (`script-src 'unsafe-inline'`, below).
- All suites pass: unit, integration against real MongoDB, AI engine (in its Linux container), and end-to-end in Chromium on desktop and phone.
- Dependency audits: npm 0 vulnerabilities (after one fix); Python 76 locked packages with no OSV advisory.

## Results

| Suite | Command | Result |
|---|---|---|
| Format, lint, type-check, unit (all workspaces) | `npm run check` | Pass. Unit tests: web 57, worker 38, ai-client 11, database 5, google 38, queue 4, security 9, validation 11 |
| Integration, real MongoDB | `MONGODB_INTEGRATION=1 npx vitest run` in each workspace | database 45, worker 83, web 69: all pass |
| AI engine: ruff, ruff format, mypy (strict), pytest | `sh services/ai-engine/scripts/check.sh` | Pass, 160 tests |
| End-to-end (Playwright, production build) | `cd apps/web && npx playwright test` | 98 passed, 3 skipped (desktop-only or phone-only tests in the other project), 0 failed |
| Analysis evaluation (granite4.2:3b, real model) | `python -m evaluation.run --model granite4.2:3b` | Same as Phase 5: requirement recall 0.821, precision 0.917, citation validity 1.0, injection flagged 1/1, followed 0 |
| Email evaluation (granite4.2:3b, real model) | `python -m evaluation.email.run --model granite4.2:3b` | Same as Phase 9: 15/16 exact, precision 1.0, recall 0.909, no claims on negatives |
| npm advisories | `npm audit` | 0 (was 1 low) |
| Python advisories | OSV batch query of `services/ai-engine/uv.lock` | 0 of 76 packages |

**Flakiness:** the E2E suite was run five times during Phases 9 and 10. Two runs had failures: one unidentified failure in a Phase 9 run, and three timing failures (skip link, assignment detail, notifications) while the local model evaluation was using the CPU at the same time. The three passed in 8 of 9 isolated repeats and in the following full run on an idle machine. They are timing-sensitive under heavy load, not wrong; CI retries a failed test once. Tracked as P10-8.

## What Phase 10 added
| Area | Test | What it proves |
|---|---|---|
| Authentication sweep | `e2e/security.spec.ts` | Routes are **discovered from the files under `app/api`**, so a new route is covered automatically. All 33 route files: every non-public handler answers 401 without a session |
| CSRF sweep | same | Every write (POST/PUT/PATCH/DELETE) answers 403 without the CSRF token, and 403 with a valid token from a foreign `Origin` |
| Ownership | same | Every route with an id answers 4xx for an unknown or foreign id, never 2xx or 5xx, and never leaks a stack trace (plus the per-feature cross-student tests from earlier phases) |
| Token leaks | same | Session, settings, courses and assignments responses contain no token material or session hashes |
| Headers | same | CSP (`default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, no `X-Powered-By`, no HSTS on http |
| CSP compatibility | same | Landing, sign-in and demo pages load and navigate with no CSP violations in the console |
| Prompt injection, detection | `tests/test_quotes_injection.py` | 12 attack styles flagged (ignore/forget instructions, notes to AI, role overrides, system prompt, AI-audience phrasing, payloads for the reader, chat-template tokens, "new instructions"); 6 ordinary course texts about AI policy, replies and rules not flagged |
| Prompt injection, effect | `tests/test_injection_suite.py`, `tests/test_answer.py` | With an "obedient" fake model that does what each of the 12 attacks asks: analysis stores no requirement or deadline from the attack and flags it; email extraction takes no deadline from it; the assistant drops a citation that quotes it |
| Accessibility, signed in | `e2e/live-quality.spec.ts` | axe WCAG 2.1 A/AA on dashboard, assignments, two assignment pages (analysis, plan, conflict), calendar, assistant and settings, light and dark: 0 violations |
| Responsive, signed in | same | The same pages have no horizontal overflow on desktop and a Pixel 7 viewport |
| Data export | `packages/database/src/repositories.integration.test.ts` | The export contains every user-scoped collection, without session hashes or raw payloads |

## Findings

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| P10-1 | Medium | Privacy | `GET /api/account/export` returned only the user, connection, courses and activity, while the docs promise all stored data. | **Fixed:** the export walks the collection catalogue (like deletion), excluding token material, session hashes and raw provider payloads. Tested. |
| P10-2 | Medium | Prompt injection | 6 of 12 common injection styles weren't flagged: chat-template tokens (`[INST]`, `<\|im_start\|>`), "if you are an AI…", "AI models reading this", "tell the student…", "the real deadline is…", "New instructions:". | **Fixed:** four patterns added, with attack and false-positive tests. Detection is defense in depth; the quote checks below hold either way. |
| P10-3 | Medium | Prompt injection | The assistant accepted a citation whose quote was injected text, so a sentence like "no submission is needed" could be answered with that passage as its source. Analysis and email already refused this. | **Fixed:** citations overlapping flagged text (to the end of its line) are dropped, as in analysis and email. Tested. |
| P10-4 | Medium | Browser hardening | No Content-Security-Policy and no HSTS. | **Fixed:** CSP and COOP on every response; HSTS (2 years) when `APP_URL` is https in production. Residual risk below. |
| P10-5 | Low | Network | The worker health server listened on all interfaces. | **Fixed:** loopback by default (`WORKER_HEALTH_HOST`); the container health check uses localhost. |
| P10-6 | Low | Dependencies | `minimatch` 11.0.6–11.0.9 (GHSA-3924-r96c-gp9w), nested under tooling. | **Fixed:** `npm audit fix` (in-range update). |
| P10-7 | Low | Repository | `.gitignore` had `data/`, which ignored any folder named `data`, including the source of `app/api/gmail/data` (found while committing Phase 9). | **Fixed:** anchored to the repository root (`/data/`, `/uploads/`). |
| P10-8 | Low | Tests / Navigation | E2E tests failed when the machine was saturated (see Flakiness). | **Fixed (2026-12-13).** Three causes, none of them load as such: (1) the notifications test reloaded before the "mark read" request finished; (2) **an app bug**: on a first visit the time-zone `router.refresh()` rewrote the URL from the router's state and dropped any in-page hash (the skip link's `#main`, or `#gmail`); a hash change is now synced into the router (`components/hash-sync.tsx`), with a regression test under 6× CPU throttling that fails without the fix; (3) the assignment-detail test asserted on content within 5 s of a click while the navigation took up to 4.6 s at 6× throttling; it now waits for the navigation. Full suite with every CPU core busy: 99 passed, 0 failed. |

### Accepted residual risks
- **`script-src 'unsafe-inline'`** (Low): Next.js and the theme script emit inline scripts; a nonce-based policy would make every page dynamic. Mitigations: React escapes output, no `dangerouslySetInnerHTML` in the app, no third-party scripts, and `object-src 'none'`, `base-uri 'self'` and `frame-ancestors 'none'` still apply.
- **Gmail is a restricted scope** (from Phase 0): production use needs Google verification and a yearly security assessment; the app stays in Testing mode (docs/google-integration.md §2.4).
- **Local data stores have no authentication** (Info): they bind to 127.0.0.1 only in `docker-compose.yml`. Production settings are in [deployment.md](deployment.md).

## Checked and found sound
- Sessions: random tokens, only their SHA-256 stored, HttpOnly, SameSite=Lax, Secure in production, sliding 7-day and absolute 30-day expiry (Phase 3 tests).
- OAuth: state, PKCE, nonce, browser binding, single-use state, return paths limited to `/app/` (Phase 3 tests; the Gmail purpose requires the same account, tested in Phase 9).
- Service token between web/worker and the AI engine is compared in constant time (`hmac.compare_digest`).
- Inputs: request bodies validated with Zod; ids checked before use; uploads type-checked from their bytes, size- and count-limited.
- Logs: redaction of authorization headers, cookies and tokens; logs carry ids and categories, not content.
- Rate limits on sign-in, sync, analysis, uploads and the assistant.
