import "server-only";
import type {
  AgentExecutionDoc,
  AgentTaskDoc,
  ApprovalRequestDoc,
  AssignmentAnalysisDoc,
  AssignmentDoc,
  AuditLogDoc,
  CourseDoc,
  DeadlineClaimDoc,
  DeadlineConflictDoc,
  DocumentDoc,
  SourceEvidenceDoc,
  SourceVersionDoc,
  StoredAnalysis,
  StoredDue,
} from "@acadely/database";
import type {
  ActivityEntry,
  AnalysisRun,
  AssignmentAnalysis,
  AssignmentDetail,
  Evidence,
  AssignmentSummary,
  AttachmentSummary,
  Conflict,
  CourseSummary,
  DueDate,
  PlanRun,
  PlanTask,
} from "@acadely/shared-types";
import { effectiveDue } from "@acadely/database";
import { isDriveFileId } from "@acadely/google";
import type { HistoryEntry } from "@/features/assignments/detail/history-panel";
import { formatDue } from "@/lib/time/deadline";

/**
 * Database documents → the view models the shared feature components render.
 * Nothing is added here that the source didn't provide. Analysis results appear only from a
 * stored analysis whose every requirement quotes its source; tasks only from a stored plan
 * built from those requirements (no time estimates); conflicts only from a stored email
 * claim whose quotes were verified against the email (Phase 9).
 */

/** Distinct, accessible course colors, assigned deterministically from the Classroom id. */
const PALETTE = [
  "#5b5bd6",
  "#0d9488",
  "#c2410c",
  "#9333ea",
  "#be123c",
  "#0369a1",
  "#4d7c0f",
  "#a16207",
  "#7c3aed",
  "#0f766e",
];

function colorFor(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? PALETTE[0]!;
}

export function courseSummary(c: CourseDoc): CourseSummary {
  return {
    id: c._id.toHexString(),
    name: c.name,
    section: c.section,
    color: colorFor(c.providerCourseId),
    sourceUrl: c.sourceUrl,
  };
}

function dueView(d: StoredDue | null): DueDate | null {
  return d
    ? { date: d.date, time: d.time, timezone: d.timezone, instant: d.instant, origin: d.origin }
    : null;
}

export function assignmentSummary(
  a: AssignmentDoc,
  taskProgress: { done: number; total: number } = { done: 0, total: 0 },
): AssignmentSummary {
  return {
    id: a._id.toHexString(),
    courseId: a.courseId.toHexString(),
    title: a.title,
    // The deadline the student works to: Classroom's, unless they chose an email's date in a
    // conflict (and Classroom still shows the date they decided against).
    due: dueView(effectiveDue(a)),
    status: a.status,
    verificationStatus: a.verificationStatus,
    sourceStatus: a.sourceStatus,
    source: {
      provider: "google_classroom",
      url: a.sourceMetadata.sourceUrl,
      providerUpdatedAt: a.sourceMetadata.providerUpdatedAt ?? a.lastSyncedAt.toISOString(),
      retrievedAt: a.lastSyncedAt.toISOString(),
      version: a.sourceVersion,
    },
    maxPoints: a.sourceMetadata.maxPoints,
    taskProgress,
  };
}

const MATERIAL_LABEL = {
  drive: "Google Drive file",
  youtube: "YouTube video",
  link: "Link",
  form: "Google Form",
  other: "Attachment",
} as const;

const FILE_TYPE_LABEL = {
  pdf: "PDF",
  docx: "Word document",
  txt: "Text file",
  unknown: "Unknown type",
} as const;

/** Plain-language reasons for analysis failures (stored as categories only). */
const PROBLEM: Record<string, string> = {
  llm_unavailable:
    "The local AI runtime (Ollama) isn't running. Start Ollama; Acadely retries automatically.",
  model_not_installed: "The configured AI model isn't installed in Ollama.",
  model_not_configured: "No AI model is configured (AI_MODEL in .env).",
  llm_bad_output: "The model's answer couldn't be used. Try analyzing again.",
  ai_engine_unreachable: "The AI engine isn't running. Acadely retries automatically.",
  ai_engine_timeout: "The analysis took too long. Try again, or use a smaller model.",
  ai_engine_auth: "The AI engine rejected the service token (check AI_ENGINE_TOKEN).",
  assignment_missing: "The assignment no longer exists.",
  internal_error: "Something went wrong while analyzing. Try again.",
};

export function analysisRunView(run: AssignmentAnalysisDoc | null): AnalysisRun | null {
  if (!run) return null;
  return {
    id: run._id.toHexString(),
    status: run.runStatus,
    problem: run.errorCategory
      ? (PROBLEM[run.errorCategory] ?? `Analysis failed (${run.errorCategory}).`)
      : null,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}

function evidenceView(e: SourceEvidenceDoc | undefined): Evidence | null {
  if (!e) return null;
  return {
    id: e._id.toHexString(),
    sourceLabel: e.sourceLabel,
    quote: e.originalText,
    charStart: e.charStart,
    charEnd: e.charEnd,
    page: e.pageNumber,
  };
}

/**
 * Only verified requirements are shown as requirements; rejected proposals (quote not found)
 * are counted in validation, never presented as facts.
 */
/**
 * `currentUploads`: ids of the readable files the student has shared now, or null when not
 * known. An analysis is stale when the assignment changed or that set of files changed (a file
 * added, or one removed whose requirements would otherwise still be shown).
 */
export function analysisView(
  stored: StoredAnalysis,
  a: AssignmentDoc,
  currentUploads: string[] | null = null,
): AssignmentAnalysis {
  const { run } = stored;
  const ev = (id: { toHexString(): string } | null) =>
    id ? evidenceView(stored.evidence.get(id.toHexString())) : null;
  const findings = run.injectionFindings;
  return {
    model: run.model ?? "unknown model",
    analyzedAt: (run.finishedAt ?? run.createdAt).toISOString(),
    sourceVersion: run.sourceVersion,
    stale:
      !run.sourceVersionId.equals(a.currentSourceVersionId) ||
      (currentUploads !== null && !sameUploads(run, currentUploads)),
    rejectedCount: run.rejectedCount,
    requirements: stored.requirements
      .filter((r) => r.verificationStatus === "verified")
      .map((r) => ({
        id: r._id.toHexString(),
        text: r.requirementText,
        type: r.requirementType,
        verification: "verified" as const,
        evidence: ev(r.sourceEvidenceId),
      })),
    missingFields: run.missingFields,
    ambiguities: run.ambiguities.map((q, i) => ({
      id: `${run._id.toHexString()}-q${i}`,
      question: q.question,
      evidence: ev(q.evidenceId),
    })),
    validation: run.validation,
    injectionWarning: findings.length
      ? `${findings.length === 1 ? "A passage" : `${findings.length} passages`} in ${[
          ...new Set(findings.map((f) => f.sourceLabel)),
        ].join(
          ", ",
        )} addressed AI tools (for example “${findings[0]?.quote ?? ""}”). It was treated as assignment text and not followed.`
      : null,
  };
}

export interface DetailExtras {
  documents?: Omit<DocumentDoc, "extractedText">[];
  analysis?: { latestRun: AssignmentAnalysisDoc | null; completed: StoredAnalysis | null };
  plan?: StoredPlan;
  /** Built by `conflictViews` (needs the student's time zone). */
  conflicts?: Conflict[];
}

/** The stored plan: current tasks, the latest run and its approval request. */
export interface StoredPlan {
  tasks: AgentTaskDoc[];
  execution: AgentExecutionDoc | null;
  approval: ApprovalRequestDoc | null;
}

/** Plain-language reasons for planning failures (stored as categories only). */
const PLAN_PROBLEM: Record<string, string> = {
  ...PROBLEM,
  ai_engine_timeout: "Planning took too long. Try again, or use a smaller model.",
  llm_bad_output: "The model's answer couldn't be used. Try creating the plan again.",
  thread_not_found: "The saved planning state is gone. Create the plan again.",
  nothing_to_resume: "This planning run has nothing left to continue. Create the plan again.",
  no_verified_requirements:
    "The analysis has no verified requirements, so there is nothing to plan from.",
  internal_error: "Something went wrong while planning. Try again.",
};

export function planRunView(
  execution: AgentExecutionDoc | null,
  approval: ApprovalRequestDoc | null,
): PlanRun | null {
  if (!execution) return null;
  const category = execution.errorCategory;
  return {
    id: execution._id.toHexString(),
    status: execution.executionStatus,
    outcome: execution.outcome,
    problem: category ? (PLAN_PROBLEM[category] ?? `Planning failed (${category}).`) : null,
    steps: execution.steps.map((s) => ({ node: s.node, summary: s.summary, ms: s.ms })),
    notes: execution.notes,
    model: execution.model,
    approval: approval
      ? {
          id: approval._id.toHexString(),
          status: approval.status,
          message: approval.payloadPreview.message,
          done: approval.payloadPreview.done,
          total: approval.payloadPreview.total,
          newTasks: approval.payloadPreview.newTasks,
        }
      : null,
    startedAt: execution.startedAt.toISOString(),
    finishedAt: execution.completedAt?.toISOString() ?? null,
  };
}

export function planTaskView(t: AgentTaskDoc): PlanTask {
  return {
    id: t._id.toHexString(),
    title: t.title,
    description: null,
    status: t.status,
    taskType: t.taskType,
    dependsOn: t.dependsOn.map((d) => d.toHexString()),
    // Acadely doesn't estimate durations: a number here would be a guess.
    estimateMinutes: null,
    requirementIds: t.requirementIds.map((r) => r.toHexString()),
  };
}

/** True when the plan was built from an older analysis than the latest completed one. */
export function planIsStale(plan: StoredPlan, latestAnalysisId: string | null): boolean {
  const first = plan.tasks[0];
  return (
    !!first && latestAnalysisId !== null && first.analysisId.toHexString() !== latestAnalysisId
  );
}

function sameUploads(run: AssignmentAnalysisDoc, current: string[]): boolean {
  const read = new Set(
    run.sources.filter((s) => s.sourceType === "attachment").map((s) => s.sourceId),
  );
  return read.size === current.length && current.every((id) => read.has(id));
}

/** Ids of the shared files an analysis would read (the worker reads processed ones only). */
export function readableUploadIds(documents: Pick<DocumentDoc, "_id" | "processingStatus">[]) {
  return documents
    .filter((d) => d.processingStatus === "processed")
    .map((d) => d._id.toHexString());
}

export function assignmentDetail(a: AssignmentDoc, extras: DetailExtras = {}): AssignmentDetail {
  const documents = extras.documents ?? [];
  const shared = new Set(documents.map((d) => d.fileName.trim().toLowerCase()));
  const picked = new Set(documents.flatMap((d) => (d.driveFileId ? [d.driveFileId] : [])));
  const classroom: AttachmentSummary[] = a.materials.map((m, i) => ({
    id: `${a._id.toHexString()}-m${i}`,
    fileName: m.title ?? MATERIAL_LABEL[m.kind],
    fileType: MATERIAL_LABEL[m.kind],
    processingStatus: "pending",
    origin: "classroom",
    note:
      m.kind !== "drive"
        ? "Listed from Classroom. Its content isn't read."
        : (m.id && picked.has(m.id)) || (m.title && shared.has(m.title.trim().toLowerCase()))
          ? "The copy you added (below) is used."
          : "Not read. To include it in the analysis, add it from Google Drive or upload a copy.",
  }));
  const uploads: AttachmentSummary[] = documents.map((d) => ({
    id: d._id.toHexString(),
    fileName: d.fileName,
    fileType: FILE_TYPE_LABEL[d.fileType],
    processingStatus: d.processingStatus,
    origin: "upload",
    note:
      d.processingStatus === "processed"
        ? `${d.origin === "drive" ? "Picked by you from Google Drive" : "Shared by you"}. ${d.pages.length ? `${d.pages.length} page${d.pages.length === 1 ? "" : "s"} read` : "Text read"}${d.truncated ? " (only the beginning: the file is very long)" : ""}.`
        : (d.processingError ?? "Couldn't be read."),
  }));
  const completed = extras.analysis?.completed ?? null;
  const plan = extras.plan;
  const tasks = plan ? plan.tasks.map(planTaskView) : [];
  return {
    ...assignmentSummary(a, {
      done: tasks.filter((t) => t.status === "done").length,
      total: tasks.length,
    }),
    originalDescription: a.originalDescription,
    attachments: [...classroom, ...uploads],
    canPickFromDrive: a.materials.some((m) => m.kind === "drive" && !!m.id && isDriveFileId(m.id)),
    analysis: completed
      ? analysisView(completed, a, extras.documents ? readableUploadIds(documents) : null)
      : null,
    analysisRun: analysisRunView(extras.analysis?.latestRun ?? null),
    planRun: plan ? planRunView(plan.execution, plan.approval) : null,
    planStale: plan ? planIsStale(plan, completed ? completed.run._id.toHexString() : null) : false,
    conflicts: extras.conflicts ?? [],
    tasks,
  };
}

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  description: "Instructions",
  due: "Due date",
  materials: "Attachments",
  maxPoints: "Points",
  workType: "Type",
  state: "State",
};

function describeDue(d: unknown, now: Date, tz: string): string {
  if (!d) return "no due date";
  const f = formatDue(d as DueDate, now, tz);
  return f.dateOnly ? `${f.label} (date only)` : f.label;
}

export function historyEntries(
  versions: Omit<SourceVersionDoc, "raw">[],
  now: Date,
  tz: string,
): HistoryEntry[] {
  return versions.map((v) => ({
    version: v.version,
    retrievedAt: v.retrievedAt.toISOString(),
    changes:
      v.diff === null
        ? ["First seen in Classroom"]
        : v.diff.map((c) => {
            if (c.field === "due")
              return `Due date changed: ${describeDue(c.before, now, tz)} → ${describeDue(c.after, now, tz)}`;
            if (c.field === "maxPoints")
              return `Points changed: ${c.before ?? "ungraded"} → ${c.after ?? "ungraded"}`;
            if (c.field === "materials") {
              const n = (x: unknown) => (Array.isArray(x) ? x.length : 0);
              return `Attachments changed (${n(c.before)} → ${n(c.after)})`;
            }
            return `${FIELD_LABEL[c.field] ?? c.field} changed`;
          }),
  }));
}

/** Audit log → activity feed entries, resolving assignment titles for readable text. */
export function activityEntries(
  log: AuditLogDoc[],
  titles: Map<string, string>,
  now: Date,
  tz: string,
): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const e of log) {
    const related = e.relatedEntityId?.toHexString() ?? null;
    const title = related ? titles.get(related) : undefined;
    const m = e.metadata;
    const n = (k: string) => (typeof m[k] === "number" ? (m[k] as number) : 0);
    let description: string | null = null;
    let status: ActivityEntry["status"] = "succeeded";
    let assignmentId: string | null = null;
    switch (e.action) {
      case "auth.signed_in":
        description = "You signed in with Google.";
        break;
      case "auth.reconnected":
        description = "You reconnected Google.";
        break;
      case "auth.disconnected":
        description = "You disconnected Google. Access was revoked.";
        break;
      case "sync.courses.completed":
        description = `Synced ${n("courses")} courses from Google Classroom.`;
        break;
      case "sync.classroom.completed":
      case "sync.classroom.partial": {
        const parts = [`${n("assignmentsCreated")} new`, `${n("assignmentsUpdated")} updated`];
        if (n("deadlineChanges"))
          parts.push(
            `${n("deadlineChanges")} deadline change${n("deadlineChanges") === 1 ? "" : "s"}`,
          );
        description = `Synced ${n("courses")} courses: ${parts.join(", ")} assignments.`;
        if (e.action === "sync.classroom.partial") {
          description += ` ${n("coursesFailed")} course${n("coursesFailed") === 1 ? "" : "s"} couldn’t be read.`;
          status = "failed";
        }
        break;
      }
      case "sync.classroom.failed":
      case "sync.courses.failed":
        description = `Sync failed (${String(m.category ?? "unknown error")}).`;
        status = "failed";
        break;
      case "assignment.detected":
        description = `New assignment: ${title ?? "an assignment"}.`;
        assignmentId = related;
        break;
      case "assignment.updated":
        description = `${title ?? "An assignment"} was edited in Classroom.`;
        assignmentId = related;
        break;
      case "assignment.deadline_changed": {
        const show = (v: unknown) =>
          typeof v === "string"
            ? describeDue(
                v.length === 10
                  ? {
                      date: v,
                      time: null,
                      timezone: "UTC",
                      instant: null,
                      origin: "classroom_structured",
                    }
                  : {
                      date: v.slice(0, 10),
                      time: v.slice(11, 19),
                      timezone: "UTC",
                      instant: v,
                      origin: "classroom_structured",
                    },
                now,
                tz,
              )
            : "no due date";
        description = `${title ?? "An assignment"}: deadline changed from ${show(m.before)} to ${show(m.after)}.`;
        assignmentId = related;
        status = "pending";
        break;
      }
      case "assignment.removed":
        description = `${title ?? "An assignment"} was removed from Classroom.`;
        assignmentId = related;
        break;
      case "assignment.restored":
        description = `${title ?? "An assignment"} is back in Classroom.`;
        assignmentId = related;
        break;
      case "assignment.analyzed": {
        const outcome =
          m.outcome === "needs_clarification"
            ? "some points need clarification"
            : m.outcome === "no_instructions"
              ? "there was no description or readable file to analyze"
              : m.outcome === "validation_failed"
                ? "no requirement could be verified against the source"
                : "requirements verified against the source";
        description = `Analyzed ${title ?? "an assignment"}: ${n("verified")} requirement${n("verified") === 1 ? "" : "s"} with evidence; ${outcome}.`;
        assignmentId = related;
        status = m.outcome === "analyzed" ? "succeeded" : "pending";
        break;
      }
      case "assignment.analysis_failed":
        description = `Analysis of ${title ?? "an assignment"} failed.`;
        assignmentId = related;
        status = "failed";
        break;
      case "plan.created":
      case "plan.replaced":
        description = `${e.action === "plan.created" ? "Created" : "Replaced"} the task plan for ${title ?? "an assignment"}: ${n("tasks")} task${n("tasks") === 1 ? "" : "s"} from verified requirements.`;
        assignmentId = related;
        break;
      case "plan.kept":
        description = `Kept your current task plan for ${title ?? "an assignment"}.`;
        assignmentId = related;
        break;
      case "plan.approval_requested":
        description = `A new plan for ${title ?? "an assignment"} needs your approval: it would replace a plan with your progress.`;
        assignmentId = related;
        status = "pending";
        break;
      case "approval.approved":
      case "approval.rejected":
        description = `You ${e.action === "approval.approved" ? "approved replacing" : "chose to keep"} the task plan for ${title ?? "an assignment"}.`;
        assignmentId = related;
        break;
      case "plan.failed":
        description = `Planning ${title ?? "an assignment"} failed.`;
        assignmentId = related;
        status = "failed";
        break;
      case "document.picked_from_drive":
        description = `You added a file from Google Drive to ${title ?? "an assignment"}.`;
        assignmentId = related;
        break;
      case "document.uploaded":
        description = `You shared a file for ${title ?? "an assignment"}.`;
        assignmentId = related;
        break;
    }
    if (!description) continue;
    out.push({
      id: e._id.toHexString(),
      at: e.timestamp.toISOString(),
      actor: e.actor,
      action: e.action,
      description,
      status,
      relatedAssignmentId: assignmentId,
    });
  }
  return out;
}

function formatStoredDue(d: StoredDue, tz: string): string {
  if (d.instant)
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(d.instant));
  return formatCalendarDay(d.date);
}

function formatCalendarDay(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Email/Classroom deadline conflicts (Phase 9) as the conflict panel shows them. Candidate 0
 * is always Classroom's value, candidate 1 the email's, each with the text it came from.
 */
export function conflictViews(
  conflicts: DeadlineConflictDoc[],
  claims: DeadlineClaimDoc[],
  tz: string,
): Conflict[] {
  const byId = new Map(claims.map((c) => [c._id.toHexString(), c]));
  return conflicts.flatMap((c): Conflict[] => {
    const claim = c.claimId ? byId.get(c.claimId.toHexString()) : undefined;
    if (!claim || c.status === "superseded") return [];
    const id = c._id.toHexString();
    const classroomValue = c.classroomDue ? formatStoredDue(c.classroomDue, tz) : "No due date";
    return [
      {
        id,
        field: "due",
        label: "Due date",
        status: c.status === "open" ? "open" : "resolved",
        candidates: [
          {
            value: classroomValue,
            sourceLabel: "Google Classroom due date",
            evidence: {
              id: `${id}-classroom`,
              sourceLabel: "Google Classroom due date",
              quote: classroomValue,
              charStart: 0,
              charEnd: classroomValue.length,
              page: null,
            },
          },
          {
            value: formatCalendarDay(claim.date),
            sourceLabel: `Email from ${claim.senderAddress ?? "your school"}, received ${formatCalendarDay(claim.receivedAt.toISOString().slice(0, 10))}`,
            evidence: {
              id: `${id}-email`,
              sourceLabel: "Email",
              quote: claim.deadlineQuote,
              charStart: 0,
              charEnd: claim.deadlineQuote.length,
              page: null,
            },
          },
        ],
      },
    ];
  });
}
