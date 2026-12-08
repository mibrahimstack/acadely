# Agent workflows (Phase 6)

Acadely's agent is the **planning workflow**. It turns an assignment's verified requirements into an ordered task plan. It runs as a LangGraph graph in the AI engine, with checkpoints stored in MongoDB, and is driven by the worker. The agent only reads and plans. It does not submit work, send email or contact anyone.

Source: `services/ai-engine/app/agent/` (graph, runner, checkpointer), `app/api/agent.py` (HTTP), `apps/worker/src/processors/plan-assignment.ts` (driver), `packages/database/src/repositories/agent.ts` (storage), `apps/web/features/assignments/detail/plan-control.tsx` (UI).

## The graph

```
START → propose (model) → validate (code) → approval (interrupt if needed) → END
```

| Node | What it does | Calls the model |
|---|---|---|
| `propose` | Sends the title and the verified requirements, labelled `R1…Rn`, inside a `<requirements>` data section. Output is constrained to the `ModelPlan` JSON schema (`think: false`, temperature 0). Prompt version `plan-v2`. | Yes, once |
| `validate` | Deterministic checks (below). | No |
| `approval` | If the current plan has tasks marked done, it pauses with `interrupt()` until the student decides. Otherwise it records "No progress to replace." | No |

### What `validate` decides (never the model)
- A task is **required** only if it cites at least one real requirement label. Anything else becomes an **optional suggestion**, whatever the model called it, and is labelled as not from the instructor.
- Unknown labels are ignored. Duplicate titles are dropped. Titles are whitespace-normalised, stripped of requirement labels the model copied into them (`(R3)`, `[R1, R2]`, `R4:`), and capped at 160 characters. In a title, a label would claim a link the task's citations may not match.
- At most 25 proposed tasks are read, and at most 5 suggestions are kept.
- Dependencies may only point to earlier tasks that were kept, so a plan can't contain a cycle.
- **Coverage:** every verified requirement the model left out becomes a task of its own (`origin: "coverage"`), titled with the requirement's own words.
- Each of these corrections is reported as a note, which the student sees under "How this plan was made".

### No time estimates
`estimateMinutes` is always `null` in the real app. A duration from a small local model would be a guess presented as a number. The demo still shows its labelled sample estimates.

## Runs, threads and resuming

- Each run is an `agentExecutions` document. Its `_id` (hex) is also the LangGraph `thread_id`, so the run's checkpoints can be found and deleted.
- The engine stores **only checkpoints**. The worker stores the outcome (tasks, steps, notes, approval). The engine holds no application data.
- `POST /v1/agent/plan/run` is idempotent per thread:
  - **New thread:** the graph starts.
  - **Unfinished thread** (crashed or killed): it continues from the last checkpoint with `invoke(None)`. Finished nodes aren't run again.
  - **Thread paused for approval:** the same approval prompt is returned.
  - **Finished thread:** the stored result is returned.
- Every thread records `user_id`. A request with a different user answers `404 thread_not_found`, so a thread id alone grants nothing.
- `POST /v1/agent/plan/resume` continues a paused thread with `Command(resume=decision)`. It returns `409 nothing_to_resume` if the thread isn't paused.

### Worker (queue `agent`, concurrency 1)
- Jobs: `plan-assignment` (job id `plan-<executionId>`) and `resume-plan` (job id `plan-resume-<approvalId>`). Up to 3 attempts, with exponential backoff starting at 30 s.
- A retryable engine error (unreachable, timeout, Ollama down) puts the run back to `queued` with the category, and BullMQ retries. On the retry the engine finds the thread's checkpoints and continues from them.
- A non-retryable error, or the last attempt, marks the run `failed` with a category. The UI turns it into a plain-language reason.
- **One active run per assignment:** a partial unique index on `{ assignmentId, active: true }`. A second request while one is queued, running or waiting for approval returns that run.

### Plan storage
- A successful run writes its tasks as a new `planVersion` and deletes older versions. Only the current plan is kept.
- Outcomes: `created` (the first plan, or a retry of the same run), `replaced` (a previous plan from another run existed), `kept_existing` (the student rejected the replacement; their plan and progress are untouched).
- Writing is idempotent per run: a retried completion doesn't write the tasks twice.

## Approval (human in the loop)

Replacing a plan that holds the student's progress is the one action the agent may not take alone (docs/security.md §7). The flow:

1. The graph pauses in `approval`. The worker marks the run `interrupted` and creates one `approvalRequests` document for it (`action: "replace_plan"`, with a preview of how many tasks are done and how many the new plan has). The audit entry is `plan.approval_requested`.
2. The UI shows the card *Replace your current plan?* with **Replace with new plan** and **Keep current plan**. No other planning run can start while it waits.
3. `POST /api/approvals/:id` records the decision (owner only, only while pending) and queues `resume-plan`. The audit entry is `approval.approved` or `approval.rejected`.
4. The worker resumes the thread with the decision. If approved, the plan is replaced. If rejected, the run ends as `kept_existing`.

Repeating the same decision re-queues the resume under the same job id. This recovers a decision whose first enqueue failed. A different decision on an answered request gets `409`.

## Data deletion
Account deletion first deletes the student's LangGraph threads (`checkpoints` and `checkpoint_writes` by `thread_id`, found through their `agentExecutions`). It then deletes the agent collections with every other user-scoped collection.

## Verification
- **Automated:**
  - `services/ai-engine/tests/test_plan_kill_resume.py` starts a child process that runs the graph against MongoDB and is **SIGKILLed** right after the `propose` checkpoint. The parent resumes the thread with a fresh saver: no second model call, and the same tasks and steps.
  - `tests/test_plan_graph.py` covers validation, pause, resume, retry and rejection, a crash mid-way, and other users' threads.
  - `tests/test_plan_api.py` covers the HTTP round trip.
  - The worker and database integration tests cover interrupt → decide → resume → replaced.
  - The E2E tests cover the stored plan, saved progress, the approval card, `409`s and ownership.
- **Manual, 2026-12-09:** the full stack with granite4.2:3b on a real analysed assignment.
  - A first run took 153 s, of which `propose` was 151 s on this CPU. It produced 5 required tasks in a dependency chain, all from the model with no coverage tasks needed. The first task cited all 7 verified requirements, which is valid but coarse; the other four cited one each.
  - A second run: the engine container was killed (`docker compose kill ai-engine-dev`) while the model was working, with 2 checkpoints stored. The worker requeued it (`ai_engine_unreachable`). After the restart, attempt 2 continued the same thread (checkpoints 2 → 5) and succeeded with outcome `replaced`.
  - Because the kill landed during the model call, `propose` ran again. The kill *after* `propose` is the automated SIGKILL test.
  - **Approval by hand:** a task was ticked (saved; it survived a reload), then *Plan again*. The run paused with "You've completed 1 of 5 tasks…" and the card appeared. *Replace with new plan* resumed the same thread and the plan was replaced. The audit shows `plan.approval_requested`, `approval.approved` and `plan.replaced`.
  - **Found:** the model copied requirement labels into titles ("… research (R3)"), and the first task's "(R3)" sat on a task citing all 7 requirements. Code now strips labels and the prompt (`plan-v2`) asks for none. Re-run: clean titles. Five model tasks plus two coverage tasks for requirements it left out.

## Not in Phase 6
- **Analysis is still a single engine call.** It is not a LangGraph graph: a crash mid-analysis retries the whole call through the job. It may move to a graph if analyses get longer.
- Cancelling a run, and student edits to task titles or descriptions (`PATCH /api/tasks/:id` accepts `status` only).
- Automatic planning after an analysis or sync. Planning is on demand.
