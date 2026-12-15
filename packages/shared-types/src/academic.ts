/**
 * View models shared by the API (docs/api-reference.md) and the UI.
 * These describe what the browser receives. Database documents live in
 * packages/database and never leave the server unmapped.
 */

export type SourceProvider = "google_classroom" | "gmail" | "manual";

/** Where a due date came from. Never "inferred": the app does not guess. */
export type DueOrigin = "classroom_structured" | "text_extracted" | "student_provided";

/**
 * A due date exactly as the source gave it.
 * - `time === null` means the source specified a date only. It must never be
 *   rendered with an invented time or shifted across time zones.
 * - `instant` is set only when both date and time are known.
 */
export interface DueDate {
  date: string; // YYYY-MM-DD, in `timezone`
  time: string | null; // HH:MM[:SS], in `timezone`
  timezone: string; // IANA zone the date/time are expressed in ("UTC" for Classroom)
  instant: string | null; // ISO-8601 UTC instant, when date + time are known
  origin: DueOrigin;
}

export type AssignmentStatus =
  "not_started" | "in_progress" | "completed_by_student" | "turned_in" | "returned";

export type VerificationStatus =
  | "pending"
  | "analyzed"
  | "needs_clarification"
  | "conflict"
  | "no_instructions"
  | "validation_failed";

export type SourceStatus = "available" | "unavailable";

export interface CourseSummary {
  id: string;
  name: string;
  section: string | null;
  /** Hex color used only for visual grouping in the UI. */
  color: string;
  sourceUrl: string | null;
}

export interface AssignmentSource {
  provider: SourceProvider;
  url: string | null;
  providerUpdatedAt: string;
  retrievedAt: string;
  version: number;
}

export interface AssignmentSummary {
  id: string;
  courseId: string;
  title: string;
  due: DueDate | null;
  status: AssignmentStatus;
  verificationStatus: VerificationStatus;
  sourceStatus: SourceStatus;
  source: AssignmentSource;
  maxPoints: number | null;
  taskProgress: { done: number; total: number };
}

export type RequirementType =
  | "deliverable"
  | "format"
  | "constraint"
  | "grading_criterion"
  | "deadline"
  | "language"
  | "resource"
  | "other";

export type RequirementVerification =
  "verified" | "unverified" | "rejected" | "needs_clarification";

/** An exact quote from a stored source, with character offsets into that source's text. */
export interface Evidence {
  id: string;
  sourceLabel: string; // e.g. "Classroom description", "rubric.pdf p. 2"
  quote: string;
  charStart: number;
  charEnd: number;
  page: number | null;
}

export interface Requirement {
  id: string;
  text: string;
  type: RequirementType;
  verification: RequirementVerification;
  evidence: Evidence | null;
}

export interface MissingField {
  field: string;
  label: string;
  explanation: string;
}

export interface Ambiguity {
  id: string;
  question: string;
  evidence: Evidence | null;
}

export interface ConflictCandidate {
  value: string;
  sourceLabel: string;
  evidence: Evidence;
}

export interface Conflict {
  id: string;
  field: string;
  label: string;
  candidates: ConflictCandidate[];
  status: "open" | "resolved";
}

export interface ValidationCheck {
  name: string;
  status: "passed" | "failed" | "warning";
  detail: string;
}

export type TaskStatus = "todo" | "in_progress" | "done" | "skipped";

export interface PlanTask {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  /** "required" tasks trace to verified requirements; "suggestion" tasks are optional and labeled. */
  taskType: "required" | "suggestion";
  dependsOn: string[];
  /** Always labeled as an estimate in the UI. */
  estimateMinutes: number | null;
  requirementIds: string[];
}

export interface AttachmentSummary {
  id: string;
  fileName: string;
  fileType: string;
  processingStatus: "pending" | "processed" | "unsupported" | "inaccessible" | "failed";
  note: string | null;
  /** "upload": a copy the student shared, uploaded or picked from Drive (deletable). Defaults to "classroom". */
  origin?: "classroom" | "upload";
}

export interface AssignmentAnalysis {
  model: string;
  analyzedAt: string;
  /** The assignment version this analysis read. */
  sourceVersion?: number;
  /** True when the assignment changed after this analysis (it describes an older version). */
  stale?: boolean;
  /** Proposed requirements dropped because their quote wasn't found in any source. */
  rejectedCount?: number;
  requirements: Requirement[];
  missingFields: MissingField[];
  ambiguities: Ambiguity[];
  validation: ValidationCheck[];
  injectionWarning: string | null;
}

export type AnalysisRunStatus = "queued" | "running" | "completed" | "failed";

/** The latest analysis request and where it stands (the UI polls this). */
export interface AnalysisRun {
  id: string;
  status: AnalysisRunStatus;
  /** A plain-language reason when the run failed or is waiting to retry. */
  problem: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export type PlanRunStatus =
  "queued" | "running" | "interrupted" | "succeeded" | "failed" | "cancelled";

/** One step of a planning run, as the agent reported it (no assignment text). */
export interface PlanRunStep {
  node: string;
  summary: string;
  ms: number;
}

/** A change the agent may not make alone: replacing a plan that holds the student's progress. */
export interface PlanApproval {
  id: string;
  status: "pending" | "approved" | "rejected" | "expired";
  message: string;
  done: number;
  total: number;
  newTasks: number;
}

/** The latest planning run and where it stands (the UI polls this). */
export interface PlanRun {
  id: string;
  status: PlanRunStatus;
  outcome: "created" | "replaced" | "kept_existing" | null;
  /** A plain-language reason when the run failed or is waiting to retry. */
  problem: string | null;
  steps: PlanRunStep[];
  notes: string[];
  model: string | null;
  approval: PlanApproval | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface AssignmentDetail extends AssignmentSummary {
  originalDescription: string | null;
  attachments: AttachmentSummary[];
  /** Some attachments can be added through Google's file picker (real app only). */
  canPickFromDrive?: boolean;
  analysis: AssignmentAnalysis | null;
  /** Latest analysis run (real app only). */
  analysisRun?: AnalysisRun | null;
  /** Latest planning run (real app only). */
  planRun?: PlanRun | null;
  /** True when the plan was built from an older analysis than the latest completed one. */
  planStale?: boolean;
  conflicts: Conflict[];
  tasks: PlanTask[];
}

export type ActivityActor = "student" | "agent" | "system";

export interface ActivityEntry {
  id: string;
  at: string;
  actor: ActivityActor;
  action: string;
  description: string;
  status: "succeeded" | "failed" | "pending";
  relatedAssignmentId: string | null;
}

export interface NotificationItem {
  id: string;
  type:
    | "deadline_reminder"
    | "assignment_detected"
    | "deadline_changed"
    | "review_required"
    | "integration_failed"
    | "daily_summary";
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  relatedAssignmentId: string | null;
}

export interface StudentProfile {
  name: string;
  email: string;
  timezone: string;
}

// ---------------------------------------------------------------- assistant (Phase 7)

export interface AssistantCitation {
  sourceType: "assignment" | "course_post" | "document";
  label: string;
  /** Verbatim text from the source. */
  quote: string;
  page: number | null;
  /** Where the student can see the source: an assignment page or the Classroom post. */
  href: string | null;
}

export interface AssistantMessage {
  id: string;
  role: "student" | "assistant";
  text: string;
  status: "answered" | "not_in_materials" | "failed" | null;
  segments: { text: string; citations: AssistantCitation[] }[];
  createdAt: string;
}

export interface AssistantConversation {
  id: string;
  title: string;
  courseId: string | null;
  updatedAt: string;
}
