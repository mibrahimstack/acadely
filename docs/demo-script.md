# Acadely — Demo script

A 5–7 minute walkthrough. Part A needs nothing but the web app (sample data at `/demo`, no Google account, no AI model). Part B shows the live features with a real Google account and the local model. Every claim below is shown on screen; numbers come from [testing.md](testing.md).

## Setup
- Part A: `npm run dev:web` (or the full stack), then open http://localhost:3000/demo. The purple banner says it is sample data and nothing is saved.
- Part B: the full local setup from the README, signed in with a Google account that is enrolled as a student in Classroom.

## Part A: the sample workspace (`/demo`)

**1. The problem (30 s).** "A student with four courses checks Classroom, email and attached files every day to find out what is due and what is actually being asked. Acadely does that checking, and shows where every fact came from."

**2. Dashboard** (`/demo/dashboard`).
- Point at the counters: active, due in 7 days, overdue, *needs your review*, tasks done.
- Overdue: *Quiz 3* is past due and not turned in.
- Recent activity distinguishes what the **system**, the **agent** and the **student** did. Note the failed entry: the agent couldn't open an attachment and says so instead of guessing.

**3. Assignments** (`/demo/assignments`).
- Search and filter; the filters live in the URL.
- Filter "no due date": *Problem set 5: Eigenvalues* has no date in Classroom, and Acadely shows "No due date in source" instead of inventing one.

**4. Evidence** (open *Lab 4: Round-robin CPU scheduler*).
- Left: the original instructions, exactly as retrieved. Right: the AI's interpretation.
- Click a requirement: its exact quote lights up in the original. Every requirement shows "Verified quote": code checked that the quote exists in the source on word boundaries. Nothing without a quote is shown as a requirement.

**5. Conflicting sources** (same page, top).
- Classroom says Friday 23:59 UTC; an email from the course account says "Friday at 5 pm" with no time zone. Both are kept, each with its quote. Nothing changes until the student chooses.

**6. Plan** (open *Project 2: Comparing classification algorithms*, tab *Task plan*).
- Time estimates are labelled "AI estimate, not a measurement"; extra tasks are labelled "Optional suggestion, not from your instructor". Tick a task and the progress count updates. The agent proposes, the student approves.

**7. Prompt injection** (open *Peer-review reflection*).
- The instructions contain text addressed to an AI. It is flagged and ignored: nothing it says becomes a requirement or a deadline.

**8. Calendar** (`/demo/calendar`): month and week views; change the time zone in Settings and every deadline re-renders.

**9. Settings** (`/demo/settings`): export all data as JSON; in the real app also disconnect Google, delete email data and delete the account.

## Part B: live (optional, 2–3 min)
1. Sign in with Google; the first sync imports courses and assignments ("Sync now" on the dashboard repeats it).
2. Open an assignment with a description and press **Analyze**. With `granite4.2:3b` on a laptop CPU this takes from seconds to a few minutes. Show the verified quotes.
3. Ask the assistant a question about a course ("When is the project due?"). The answer cites the post or file it came from, or says it isn't in the materials.
4. Optional: Settings → School email → Connect Gmail. Deadlines are only taken from mail sent from the school's domains, and only when the sentence itself names the assignment and the date.

## Closing (30 s)
- "Measured, not claimed": the analysis, email and assistant evaluations in [testing.md](testing.md) were run with the real local model; the misses are reported too.
- Security: [test-report.md](test-report.md), with an API sweep that discovers every route, a prompt-injection suite, and accessibility checks.
- Privacy: local model, minimum Google scopes, export and deletion.

## Likely questions
- *Why a small local model?* Privacy and cost: course content never leaves the server. Code checks every claim the model makes, so a smaller model misses more but doesn't make things up.
- *What if the model invents a quote?* It's rejected, and the rejection is counted in the evaluations.
- *Does it submit work or email teachers?* No. It reads, analyzes, plans and reminds.
