import "server-only";
import type {
  AssignmentDoc,
  AuditLogDoc,
  CourseDoc,
  SourceVersionDoc,
  StoredDue,
} from "@acadely/database";
import type {
  ActivityEntry,
  AssignmentDetail,
  AssignmentSummary,
  AttachmentSummary,
  CourseSummary,
  DueDate,
} from "@acadely/shared-types";
import type { HistoryEntry } from "@/features/assignments/detail/history-panel";
import { formatDue } from "@/lib/time/deadline";

/**
 * Database documents → the view models the shared feature components render.
 * Nothing is added here that the source didn't provide: no analysis, tasks or conflicts
 * exist yet (Phases 5–6), so those stay empty rather than being filled with guesses.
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

export function assignmentSummary(a: AssignmentDoc): AssignmentSummary {
  return {
    id: a._id.toHexString(),
    courseId: a.courseId.toHexString(),
    title: a.title,
    due: dueView(a.due),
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
    taskProgress: { done: 0, total: 0 },
  };
}

const MATERIAL_LABEL = {
  drive: "Google Drive file",
  youtube: "YouTube video",
  link: "Link",
  form: "Google Form",
  other: "Attachment",
} as const;

export function assignmentDetail(a: AssignmentDoc): AssignmentDetail {
  const attachments: AttachmentSummary[] = a.materials.map((m, i) => ({
    id: `${a._id.toHexString()}-m${i}`,
    fileName: m.title ?? MATERIAL_LABEL[m.kind],
    fileType: MATERIAL_LABEL[m.kind],
    processingStatus: "pending",
    note:
      m.kind === "drive"
        ? "Not read yet. Reading attachments arrives with analysis (Phase 5), and you'll choose which files to share."
        : "Listed from Classroom. Its content isn't read.",
  }));
  return {
    ...assignmentSummary(a),
    originalDescription: a.originalDescription,
    attachments,
    analysis: null,
    conflicts: [],
    tasks: [],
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
