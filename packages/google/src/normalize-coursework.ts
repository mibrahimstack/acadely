import type {
  ClassroomAnnouncement,
  ClassroomCourseWork,
  ClassroomCourseWorkMaterial,
  ClassroomDate,
  ClassroomTimeOfDay,
  SubmissionState,
} from "./classroom";

/**
 * Classroom coursework → provider-neutral assignment records. Pure functions: values are
 * copied as given; nothing is inferred (no invented due times, no guessed descriptions).
 */

/** Same shape as DueDate in @acadely/shared-types (kept local so this package stays standalone). */
export interface NormalizedDue {
  date: string; // YYYY-MM-DD in `timezone`
  time: string | null; // HH:MM:SS in `timezone`
  timezone: "UTC"; // Classroom dueDate/dueTime are UTC (CourseWork reference)
  instant: string | null; // ISO instant when date and time are both known
  origin: "classroom_structured";
}

export interface MaterialRef {
  kind: "drive" | "youtube" | "link" | "form" | "other";
  /** Drive file id / YouTube id. Used later (Phase 5) to fetch attachments the student shares. */
  id: string | null;
  title: string | null;
  url: string | null;
}

export interface NormalizedAssignmentRecord {
  providerAssignmentId: string;
  title: string;
  description: string | null;
  due: NormalizedDue | null;
  sourceUrl: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
  workType: string | null;
  /** Null when Classroom says the work is ungraded (maxPoints zero or unspecified). */
  maxPoints: number | null;
  state: string | null;
  materials: MaterialRef[];
  raw: Record<string, unknown>;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function isValidDate(d: ClassroomDate): boolean {
  if (!d.year || !d.month || !d.day) return false;
  const probe = new Date(Date.UTC(d.year, d.month - 1, d.day));
  return (
    probe.getUTCFullYear() === d.year &&
    probe.getUTCMonth() === d.month - 1 &&
    probe.getUTCDate() === d.day
  );
}

/**
 * Due date exactly as Classroom states it (UTC).
 * - No dueDate → null (never estimated).
 * - dueDate without dueTime → date-only. (Classroom documents that it sets 23:59 when a teacher
 *   gives no time; if the API still omits dueTime, Acadely does not add 23:59 itself.)
 * - dueTime present → fields omitted inside it are 0, per protobuf JSON rules for TimeOfDay
 *   (so `{}` is 00:00 and `{ hours: 9 }` is 09:00).
 * - An impossible date (e.g. Feb 30) → null; it's preserved in `raw` and never "fixed".
 */
export function normalizeDue(
  dueDate?: ClassroomDate,
  dueTime?: ClassroomTimeOfDay,
): NormalizedDue | null {
  if (!dueDate || !isValidDate(dueDate)) return null;
  const date = `${pad(dueDate.year, 4)}-${pad(dueDate.month)}-${pad(dueDate.day)}`;
  if (!dueTime)
    return { date, time: null, timezone: "UTC", instant: null, origin: "classroom_structured" };
  const h = dueTime.hours ?? 0;
  const m = dueTime.minutes ?? 0;
  const s = dueTime.seconds ?? 0;
  if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) return null;
  const time = `${pad(h)}:${pad(m)}:${pad(s)}`;
  return {
    date,
    time,
    timezone: "UTC",
    instant: `${date}T${time}Z`,
    origin: "classroom_structured",
  };
}

function materialRef(m: unknown): MaterialRef {
  const mat = (m ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  if (mat.driveFile) {
    const f = (mat.driveFile.driveFile ?? {}) as Record<string, unknown>;
    return { kind: "drive", id: str(f.id), title: str(f.title), url: str(f.alternateLink) };
  }
  if (mat.youtubeVideo) {
    const v = mat.youtubeVideo;
    return { kind: "youtube", id: str(v.id), title: str(v.title), url: str(v.alternateLink) };
  }
  if (mat.link)
    return { kind: "link", id: null, title: str(mat.link.title), url: str(mat.link.url) };
  if (mat.form)
    return { kind: "form", id: null, title: str(mat.form.title), url: str(mat.form.formUrl) };
  return { kind: "other", id: null, title: null, url: null };
}

export function normalizeCourseWork(cw: ClassroomCourseWork): NormalizedAssignmentRecord {
  return {
    providerAssignmentId: cw.id,
    title: cw.title,
    description: cw.description?.length ? cw.description : null,
    due: normalizeDue(cw.dueDate, cw.dueTime),
    sourceUrl: cw.alternateLink ?? null,
    providerCreatedAt: cw.creationTime ?? null,
    providerUpdatedAt: cw.updateTime ?? null,
    workType: cw.workType ?? null,
    maxPoints: typeof cw.maxPoints === "number" && cw.maxPoints > 0 ? cw.maxPoints : null,
    state: cw.state ?? null,
    materials: (cw.materials ?? []).map(materialRef),
    raw: { ...cw },
  };
}

/**
 * Submission state → Acadely status, only where Classroom is authoritative.
 * TURNED_IN/RETURNED come from Classroom. NEW/CREATED/RECLAIMED mean "not submitted", and
 * whether work is in progress is the student's own record (Phase 6), so null is returned.
 */
export function submissionStatus(
  state: SubmissionState | undefined,
): "turned_in" | "returned" | null {
  if (state === "TURNED_IN") return "turned_in";
  if (state === "RETURNED") return "returned";
  return null;
}

/** Same shape as NormalizedCoursePost in @acadely/database (kept local: standalone package). */
export interface NormalizedPostRecord {
  kind: "material" | "announcement";
  providerPostId: string;
  title: string | null;
  text: string | null;
  materials: MaterialRef[];
  sourceUrl: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
}

const textOrNull = (v: string | undefined) => (v && v.trim() ? v : null);

/** Classroom "Material" post → course post. The description is kept exactly as written. */
export function normalizeCourseWorkMaterial(m: ClassroomCourseWorkMaterial): NormalizedPostRecord {
  return {
    kind: "material",
    providerPostId: m.id,
    title: textOrNull(m.title),
    text: textOrNull(m.description),
    materials: (m.materials ?? []).map(materialRef),
    sourceUrl: m.alternateLink ?? null,
    providerCreatedAt: m.creationTime ?? null,
    providerUpdatedAt: m.updateTime ?? null,
  };
}

/** Announcement → course post. Announcements have no title in the Classroom API. */
export function normalizeAnnouncement(a: ClassroomAnnouncement): NormalizedPostRecord {
  return {
    kind: "announcement",
    providerPostId: a.id,
    title: null,
    text: textOrNull(a.text),
    materials: (a.materials ?? []).map(materialRef),
    sourceUrl: a.alternateLink ?? null,
    providerCreatedAt: a.creationTime ?? null,
    providerUpdatedAt: a.updateTime ?? null,
  };
}
