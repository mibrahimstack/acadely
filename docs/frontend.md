# Acadely — Frontend Architecture

Status: **Phase 2**. The UI foundation is built and runs on demo data only. Real data arrives in Phase 3 and later.

## Routes

| Route | What it is | Data |
|---|---|---|
| `/` | Marketing landing page (`app/(marketing)`) | Static |
| `/signin` | Permission explanation; Google sign-in is disabled until Phase 3 | Static |
| `/demo` | Redirects to `/demo/dashboard` | — |
| `/demo/dashboard` | Summary, overdue, upcoming, review queue, next 7 days, activity | Demo |
| `/demo/assignments` | Search, filters and sorting, kept in the URL | Demo |
| `/demo/assignments/[id]` | Instructions vs. AI interpretation, conflicts, task plan, checks, files | Demo |
| `/demo/calendar` | Month and week views, plus work with no due date | Demo |
| `/demo/settings` | Profile, time zone, notifications, AI model, Google connection, export/delete | Demo |
| `/app` | Redirects to `/app/dashboard` | — |
| `/app/dashboard` | The full dashboard with real data (overdue, upcoming, next 7 days, activity from the audit log). Shows **"Awaiting analysis"** instead of "Needs your review: 0" until Phase 5, and hides the task tile until Phase 6 | Live (session required) |
| `/app/assignments` | Real coursework with search, filters and sort (same component as the demo) | Live |
| `/app/assignments/[id]` | Original instructions, attachments list, **Change history** (versions with what changed). No "Mark reviewed" until reviews can be saved (Phase 5) | Live |
| `/app/calendar` | Real deadlines by month and week; work with no due date listed separately | Live |
| `/app/courses` | Synced Classroom courses, "Sync now" with live status | Live |
| `/app/settings` | Same form as the demo, saved via `PATCH /api/settings`; connection, disconnect, sign out, export, delete | Live |
| `/api/health` | Service health (Phase 1) | Live |

Courses, Assistant and Activity pages are added in Phases 3, 7 and 6. Navigation lists only pages that exist.

## Signed-in workspace (`/app`, Phase 3)

- `features/app/live-context.ts` is the per-request context: `requireUser()` (redirects to /signin), the time zone (saved setting → browser cookie → UTC) and `now`. Like the demo context, it's called only inside `<Suspense>`, never at a layout's top level (Next.js auth-with-Cache-Components guide).
- A connection banner appears above every page when Google needs attention (not connected, `needs_reauth`, `error`, `revoked`), with the specific reason and a Reconnect button.
- Client writes go through `lib/client/api.ts` (`apiFetch`), which adds the CSRF header and turns error responses into readable messages.
- Browser-safe imports: client components import `@acadely/google/errors`, never `@acadely/google` (which pulls in the Node-only `google-auth-library`).

## Demo mode

- Feature components in `features/*` never fetch data. They receive view models (`packages/shared-types/src/academic.ts`) as props.
- `/demo/*` pages feed them from `features/demo/demo-data.ts`. Every `/demo` page shows the **Demo mode** banner and a "Sample data" badge, and demo actions show a "this change isn't saved" toast.
- No other route renders demo data. In Phase 3, `/app/*` pages reuse the same feature components with data from the API.
- Demo evidence is built with `evidenceIn()`, which throws if a quote isn't found verbatim in its source. Tests enforce the zero-guessing rules on the demo dataset too.

## Rendering rules (Next.js 16 with Cache Components)

- Anything that reads request-time data (cookies, the current time, URL params, `usePathname`) sits inside a `<Suspense>` boundary. The static shell is prerendered and the data section streams in behind a skeleton. This is where every loading skeleton comes from.
- The demo context (`features/demo/demo-context.ts`) is memoized per request with React `cache()`. It calls `connection()`, reads the time-zone cookie, and passes `now` as an ISO string so server and client render identical text.
- **Status codes for unknown dynamic ids:** with Cache Components and Partial Prefetching, `notFound()` inside Suspense renders the not-found UI with **200 + `noindex`**. This is documented Next.js behavior, because the response has already started streaming. Unknown top-level routes return a real 404, and API routes will return real 404s.

## Time zones and deadlines

- `TimezoneCookie` (client) stores the browser's IANA zone in `acadely_tz` on the first visit and refreshes the page. A zone chosen in Settings is marked manual (`acadely_tz_manual=1`) and never overwritten.
- `lib/server/student-timezone.ts` reads the cookie on the server. Until it exists, UTC is used and the dashboard says so.
- `lib/time/deadline.ts` handles deadlines. An exact deadline (`instant`) is converted to the student's zone. A **date-only deadline is formatted as a calendar date and never shifted or given a time**, and the UI labels it "date only". Overdue status is computed per minute for exact deadlines and per calendar day for date-only ones. Submitted and removed work is never overdue.
- Calendar weeks start on Monday (ISO 8601), in `lib/time/calendar.ts`.

## Design system

- Tokens are in `app/globals.css` (oklch). Chalkboard green (`primary`, `ink`) on white, with one highlighter yellow (`highlight`) that marks evidence, the current place and demo mode; in dark mode the yellow is also the primary. Set in Schibsted Grotesk. There are also semantic `success`, `warning`, `info` and `destructive` plus `*-soft` backgrounds. Light and dark themes come from `next-themes`.
- Components are shadcn/ui (Radix base, `radix-nova` style) in `components/ui`. Local changes are marked with an "Acadely change" comment:
  - `CardTitle` renders a real heading (h2 by default, configurable with `as`).
  - `hooks/use-mobile.ts` uses `useSyncExternalStore` instead of calling setState in an effect.
- Every `SelectValue` gets explicit children, so the selected label is in the server HTML. Radix otherwise renders it only after the option list mounts.
- Motion is CSS only and defined in `globals.css`, all behind `prefers-reduced-motion: no-preference`: `.marker-sweep` draws the highlighter over a quote, `.note-in` and `.line-draw` bring in the finding it proves, `.settle` staggers a page's blocks, `.marker-hover` highlights a row's title. Every animation ends in the element's normal state. Below-the-fold sections use a scroll-driven `.reveal` animation that only runs where `animation-timeline: view()` is supported. Content is never hidden in server HTML. The `motion` package was removed for this reason; see the implementation log.

## Accessibility

- There is one `<main>` landmark (the sidebar inset or the marketing `<main>`) with `id="main"`, and a "Skip to content" link.
- The heading hierarchy is h1 for the page title, then h2 for cards and sections.
- Every route is checked with axe (WCAG 2.1 A/AA) in light and dark mode (`e2e/accessibility.spec.ts`).
- Status is never conveyed by color alone. Badges carry text and icons, and tooltips explain verification states.
