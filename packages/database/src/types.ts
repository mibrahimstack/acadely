import type { ObjectId } from "mongodb";

/** Stored shape of an AES-GCM encrypted value (see @acadely/security). */
export interface EncryptedField {
  v: string;
  iv: string;
  tag: string;
  ct: string;
}

export interface UserPreferences {
  notifications: {
    browser: boolean;
    email: boolean;
    reminderLeadHours: number;
    dailySummary: boolean;
  };
  ai: { provider: "ollama"; model: string };
}

export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  profileImage: string | null;
  timezone: string | null;
  /**
   * The zone the student's browser reported (Phase 8). Used by background jobs only while
   * `timezone` (chosen in Settings) is null. Never guessed from IP.
   */
  detectedTimezone?: string | null;
  preferences: UserPreferences;
  /** Phase 9: opt-in Gmail deadline checking. Absent until the student sets it up. */
  gmail?: GmailSettings;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDoc {
  _id: ObjectId;
  userId: ObjectId;
  sessionHash: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent: string | null;
}

export type OAuthPurpose = "signin" | "reconnect" | "connect_gmail" | "pick_drive";

export interface OAuthStateDoc {
  _id: ObjectId;
  stateHash: string;
  /** Hash of the random value in the pre-auth cookie: binds the state to this browser. */
  browserBindingHash: string;
  nonce: string;
  codeVerifierEnc: EncryptedField;
  purpose: OAuthPurpose;
  userId: ObjectId | null;
  returnTo: string;
  /** pick_drive only: the assignment the picked files belong to. */
  assignmentId?: ObjectId;
  createdAt: Date;
}

export type ConnectionStatus = "active" | "needs_reauth" | "revoked" | "error";

export interface ConnectedAccountDoc {
  _id: ObjectId;
  userId: ObjectId;
  provider: "google";
  providerAccountId: string; // Google `sub`
  email: string;
  hostedDomain: string | null;
  encryptedAccessToken: EncryptedField | null;
  encryptedRefreshToken: EncryptedField | null;
  grantedScopes: string[];
  expiresAt: Date | null;
  connectionStatus: ConnectionStatus;
  lastErrorCategory: string | null;
  connectedAt: Date;
  updatedAt: Date;
}

/** What may leave the server: never token material. */
export type PublicConnectedAccount = Omit<
  ConnectedAccountDoc,
  "encryptedAccessToken" | "encryptedRefreshToken"
>;

export interface CourseDoc {
  _id: ObjectId;
  userId: ObjectId;
  connectedAccountId: ObjectId;
  provider: "google_classroom";
  providerCourseId: string;
  name: string;
  section: string | null;
  description: string | null;
  room: string | null;
  courseState: string | null;
  sourceUrl: string | null;
  providerUpdatedAt: string | null;
  sourceStatus: "available" | "unavailable";
  raw: Record<string, unknown>;
  lastSyncedAt: Date;
  createdAt: Date;
}

/**
 * A course post the student can see in Classroom: a "Material" (readings, slides, links) or an
 * announcement. Text is stored exactly as Classroom returns it; attached files are listed, not
 * read (no Drive access), like assignment attachments.
 */
export interface CoursePostDoc {
  _id: ObjectId;
  userId: ObjectId;
  connectedAccountId: ObjectId;
  courseId: ObjectId;
  provider: "google_classroom";
  kind: "material" | "announcement";
  providerPostId: string;
  /** Materials have a title; announcements don't. */
  title: string | null;
  /** Material description or announcement text; null when empty. */
  text: string | null;
  materials: { kind: string; id: string | null; title: string | null; url: string | null }[];
  sourceUrl: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
  contentHash: string;
  sourceStatus: "available" | "unavailable";
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** Text the assistant can search. Each kind maps to one stored record. */
export type ChunkSourceType = "assignment" | "course_post" | "document";

/**
 * One searchable passage of a stored source, with offsets into that source's text so a citation
 * can be shown in place. Rebuilt whenever the source's text changes (`sourceHash`). The vector
 * lives in Qdrant under the chunk's id; this record is the source of truth for rebuilding it.
 */
export interface SourceChunkDoc {
  _id: ObjectId;
  userId: ObjectId;
  courseId: ObjectId | null;
  assignmentId: ObjectId | null;
  sourceType: ChunkSourceType;
  sourceId: ObjectId;
  sourceHash: string;
  /** Shown with citations, e.g. "Announcement, 3 Dec" or "rubric.pdf". */
  label: string;
  chunkIndex: number;
  text: string;
  charStart: number;
  charEnd: number;
  page: number | null;
  embeddingModel: string;
  createdAt: Date;
}

/** "partial": the run finished but some courses couldn't be read (see courseErrors). */
export type SyncStatus = "running" | "succeeded" | "partial" | "failed";

/** Named counters for a run, e.g. courses, assignmentsCreated, deadlineChanges. */
export type SyncCounts = Record<string, number>;

export interface SyncRunDoc {
  _id: ObjectId;
  userId: ObjectId;
  connectedAccountId: ObjectId;
  provider: "google_classroom";
  /** "courses" = course list only (Phase 3 runs); "classroom" = courses + coursework. */
  scope: "courses" | "classroom";
  trigger: "signin" | "student" | "schedule";
  status: SyncStatus;
  startedAt: Date;
  finishedAt: Date | null;
  counts: SyncCounts | null;
  errorCategory: string | null;
  /** Courses whose coursework couldn't be read in this run, with the error category. */
  courseErrors?: { providerCourseId: string; category: string }[];
}

export type AuditActor = "student" | "agent" | "system";

export interface AuditLogDoc {
  _id: ObjectId;
  userId: ObjectId;
  action: string;
  actor: AuditActor;
  relatedEntityId: ObjectId | null;
  timestamp: Date;
  /** Never tokens, email bodies or assignment content. */
  metadata: Record<string, string | number | boolean | null>;
}

/** Due date exactly as the source stated it (see @acadely/google normalizeDue). */
export interface StoredDue {
  date: string;
  time: string | null;
  timezone: string;
  instant: string | null;
  origin: "classroom_structured" | "text_extracted" | "student_provided";
}

export interface StoredMaterial {
  kind: "drive" | "youtube" | "link" | "form" | "other";
  id: string | null;
  title: string | null;
  url: string | null;
}

/** The versioned content of an assignment: what the hash covers and diffs compare. */
export interface AssignmentContent {
  title: string;
  description: string | null;
  due: StoredDue | null;
  materials: StoredMaterial[];
  maxPoints: number | null;
  workType: string | null;
  state: string | null;
}

export type AssignmentStatusValue =
  "not_started" | "in_progress" | "completed_by_student" | "turned_in" | "returned";

export interface SubmissionSnapshot {
  state: string | null;
  late: boolean;
  assignedGrade: number | null;
  updateTime: string | null;
  url: string | null;
}

export interface AssignmentDoc {
  _id: ObjectId;
  userId: ObjectId;
  courseId: ObjectId;
  connectedAccountId: ObjectId;
  provider: "google_classroom";
  providerCourseId: string;
  providerAssignmentId: string;
  title: string;
  originalDescription: string | null;
  due: StoredDue | null;
  materials: StoredMaterial[];
  sourceMetadata: {
    sourceUrl: string | null;
    providerCreatedAt: string | null;
    providerUpdatedAt: string | null;
    workType: string | null;
    maxPoints: number | null;
    state: string | null;
  };
  contentHash: string;
  sourceVersion: number;
  currentSourceVersionId: ObjectId;
  submission: SubmissionSnapshot | null;
  status: AssignmentStatusValue;
  verificationStatus:
    | "pending"
    | "analyzed"
    | "needs_clarification"
    | "conflict"
    | "no_instructions"
    | "validation_failed";
  sourceStatus: "available" | "unavailable";
  /**
   * Phase 9: a deadline the student chose when an email disagreed with Classroom. Applies
   * only while Classroom's due date is still the one it was decided against
   * (`classroomDueKey`); if Classroom changes, Classroom's new date wins again.
   */
  studentDue?: { due: StoredDue; conflictId: ObjectId; classroomDueKey: string } | null;
  firstSeenAt: Date;
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface FieldChange {
  field: keyof AssignmentContent;
  before: unknown;
  after: unknown;
}

export interface SourceVersionDoc {
  _id: ObjectId;
  userId: ObjectId;
  entityType: "assignment";
  entityId: ObjectId;
  version: number;
  contentHash: string;
  content: AssignmentContent;
  /** The provider payload exactly as retrieved. Never modified. */
  raw: Record<string, unknown>;
  retrievedAt: Date;
  providerUpdatedAt: string | null;
  /** Field-level changes vs. the previous version (null for version 1). */
  diff: FieldChange[] | null;
}

// ---------------------------------------------------------------- Phase 5: analysis

export type RequirementTypeValue =
  | "deliverable"
  | "format"
  | "constraint"
  | "grading_criterion"
  | "deadline"
  | "language"
  | "resource"
  | "other";

export type EvidenceSourceType = "coursework_description" | "attachment";

/** An exact quoted span of a stored source (docs/database.md "sourceEvidence"). */
export interface SourceEvidenceDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  analysisId: ObjectId;
  sourceType: EvidenceSourceType;
  /** "description" for the coursework text, or the document id (hex) for an uploaded file. */
  sourceId: string;
  sourceLabel: string;
  /** The assignment version whose text (or attached documents) the offsets refer to. */
  sourceVersionId: ObjectId;
  sourceUrl: string | null;
  originalText: string;
  charStart: number;
  charEnd: number;
  pageNumber: number | null;
  retrievedAt: Date;
  /** SHA-256 of the full source text the offsets refer to. */
  contentHash: string;
}

export interface AssignmentRequirementDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  analysisId: ObjectId;
  order: number;
  requirementText: string;
  requirementType: RequirementTypeValue;
  sourceEvidenceId: ObjectId | null;
  extractionMethod: "llm_quoted";
  verificationStatus: "verified" | "rejected";
  rejectionReason: string | null;
  isOptionalSuggestion: false;
  createdAt: Date;
}

export type AnalysisRunStatus = "queued" | "running" | "completed" | "failed";
export type AnalysisOutcome =
  "analyzed" | "needs_clarification" | "no_instructions" | "validation_failed";

/** The sources an analysis read, so a result can be traced back and re-checked. */
export interface AnalysisSourceRef {
  sourceId: string;
  sourceType: EvidenceSourceType;
  label: string;
  contentHash: string;
  chars: number;
}

/** One analysis run (docs/database.md "assignmentAnalyses"). */
export interface AssignmentAnalysisDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  sourceVersionId: ObjectId;
  sourceVersion: number;
  trigger: "student" | "sync";
  runStatus: AnalysisRunStatus;
  /** true only while queued or running; a partial unique index allows one active run per assignment. */
  active?: true;
  outcome: AnalysisOutcome | null;
  model: string | null;
  promptVersion: string | null;
  sources: AnalysisSourceRef[];
  unreadAttachments: string[];
  ambiguities: { question: string; evidenceId: ObjectId }[];
  deadlineEvidenceIds: ObjectId[];
  missingFields: { field: string; label: string; explanation: string }[];
  validation: { name: string; status: "passed" | "warning" | "failed"; detail: string }[];
  injectionFindings: { sourceLabel: string; quote: string; pattern: string }[];
  proposedCount: number;
  rejectedCount: number;
  durationMs: number | null;
  /** Category only (e.g. "llm_unavailable"); never model output or source text. */
  errorCategory: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export type DocumentProcessingStatus =
  "pending" | "processed" | "unsupported" | "inaccessible" | "failed";

/**
 * A file the student shared for an assignment. Only the extracted text is kept; the original
 * bytes are not stored (less personal data at rest; the student still has the file).
 */
export interface DocumentDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  courseId: ObjectId;
  /** "drive": picked by the student in Google's file picker. Both keep only the text. */
  origin: "upload" | "drive";
  /** Set when origin is "drive": matches the Classroom attachment it was picked from. */
  driveFileId?: string;
  fileName: string;
  /** Detected from the bytes, never from the name or the browser's MIME type. */
  fileType: "pdf" | "docx" | "txt" | "unknown";
  sizeBytes: number;
  sha256: string;
  extractedText: string;
  pages: { page: number; charStart: number; charEnd: number }[];
  truncated: boolean;
  processingStatus: DocumentProcessingStatus;
  processingError: string | null;
  createdAt: Date;
}

// ---------------------------------------------------------------- agent (Phase 6)

export type AgentExecutionStatus =
  "queued" | "running" | "interrupted" | "succeeded" | "failed" | "cancelled";

/** One graph node's outcome, as reported by the AI engine (no assignment text). */
export interface AgentStepRecord {
  node: string;
  summary: string;
  ms: number;
}

/**
 * One planning run. Its id is also the LangGraph thread id, so the engine's checkpoints for
 * the run can be found (and deleted with the account).
 */
export interface AgentExecutionDoc {
  _id: ObjectId;
  userId: ObjectId;
  workflowId: "plan_assignment";
  threadId: string;
  assignmentId: ObjectId;
  /** The analysis whose verified requirements the plan is built from. */
  analysisId: ObjectId;
  trigger: "student";
  executionStatus: AgentExecutionStatus;
  /** Set while queued, running or waiting for approval: one such run per assignment. */
  active?: true;
  /** What the run did to the plan once finished. */
  outcome: "created" | "replaced" | "kept_existing" | null;
  attempt: number;
  steps: AgentStepRecord[];
  notes: string[];
  model: string | null;
  promptVersion: string | null;
  errorCategory: string | null;
  startedAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export type AgentTaskStatus = "todo" | "in_progress" | "done" | "skipped";

/** A task in the student's plan. Only the latest `planVersion` per assignment is current. */
export interface AgentTaskDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  executionId: ObjectId;
  analysisId: ObjectId;
  planVersion: number;
  order: number;
  title: string;
  /** Verified requirements (assignmentRequirements) this task works toward. Empty for suggestions. */
  requirementIds: ObjectId[];
  dependsOn: ObjectId[];
  /** "required" traces to a verified requirement; "suggestion" is optional and labeled. */
  taskType: "required" | "suggestion";
  /** "coverage": added by code for a requirement the model's plan left out. */
  origin: "model" | "coverage";
  generatedBy: "agent";
  status: AgentTaskStatus;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

/**
 * A decision the agent may not make alone. v1 has one internal action, replacing a plan that
 * holds the student's progress; no external action (email, submission) exists.
 */
export interface ApprovalRequestDoc {
  _id: ObjectId;
  userId: ObjectId;
  executionId: ObjectId;
  assignmentId: ObjectId;
  action: "replace_plan";
  payloadPreview: { message: string; done: number; total: number; newTasks: number };
  status: ApprovalStatus;
  createdAt: Date;
  decidedAt: Date | null;
}

// ---------------------------------------------------------------- assistant (Phase 7)

export interface ConversationDoc {
  _id: ObjectId;
  userId: ObjectId;
  /** Questions are searched within this course when set; across all courses otherwise. */
  courseId: ObjectId | null;
  /** The first question, shortened. */
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A citation as verified by the AI engine: the quote occurs at these offsets of the source. */
export interface StoredCitation {
  sourceType: ChunkSourceType;
  sourceId: ObjectId;
  chunkIndex: number;
  label: string;
  quote: string;
  charStart: number;
  charEnd: number;
  page: number | null;
  courseId: ObjectId | null;
  assignmentId: ObjectId | null;
}

export interface MessageDoc {
  _id: ObjectId;
  userId: ObjectId;
  conversationId: ObjectId;
  role: "student" | "assistant";
  text: string;
  /** Assistant only. "failed": the engine couldn't answer (category in `error`). */
  status: "answered" | "not_in_materials" | "failed" | null;
  segments: { text: string; citations: StoredCitation[] }[];
  error: string | null;
  model: string | null;
  embeddingModel: string | null;
  promptVersion: string | null;
  durationMs: number | null;
  createdAt: Date;
}

// ---------------------------------------------------------------- Phase 8: notifications

export type NotificationTypeValue =
  | "deadline_reminder"
  | "deadline_changed"
  | "assignment_detected"
  | "daily_summary"
  /** Phase 9: an email and Classroom disagree about a deadline; the student must choose. */
  | "review_required";

export interface NotificationDoc {
  _id: ObjectId;
  userId: ObjectId;
  type: NotificationTypeValue;
  title: string;
  message: string;
  /** The assignment the notification is about, or null (daily summary). */
  relatedEntityId: ObjectId | null;
  /** Unique per student: the same event can never produce a second notification. */
  idempotencyKey: string;
  channels: { channel: "in_app"; status: "delivered"; sentAt: Date }[];
  readAt: Date | null;
  createdAt: Date;
}

// ---------------------------------------------------------------- Phase 9: Gmail

export interface GmailScanSummary {
  at: Date;
  status: "succeeded" | "failed" | "skipped";
  /** Category only (e.g. permission_denied, engine_unavailable); never message content. */
  errorCategory: string | null;
  counts: Record<string, number>;
}

export interface GmailSettings {
  enabled: boolean;
  /** School email domains; only mail from these senders is read. */
  domains: string[];
  lookbackDays: number;
  updatedAt: Date;
  lastScan: GmailScanSummary | null;
}

/**
 * One fetched email. The body is never stored: only who sent it, when, and (for academic
 * mail) its subject. Deadline quotes live in `deadlineClaims`.
 */
export interface EmailMessageDoc {
  _id: ObjectId;
  userId: ObjectId;
  provider: "gmail";
  providerMessageId: string;
  threadId: string;
  receivedAt: Date;
  senderAddress: string | null;
  /** Kept only when the message produced a deadline claim. */
  subject: string | null;
  outcome: "deadline_found" | "no_deadline" | "no_date" | "sender_mismatch";
  claimCount: number;
  model: string | null;
  promptVersion: string | null;
  processedAt: Date;
}

/** A deadline an email states for one assignment, backed by two verified quotes. */
export interface DeadlineClaimDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  emailMessageId: ObjectId;
  providerMessageId: string;
  senderAddress: string | null;
  receivedAt: Date;
  /** Words in the email naming the assignment (verified verbatim). */
  assignmentQuote: string;
  /** Words in the email stating the deadline (verified verbatim; contains exactly one date). */
  deadlineQuote: string;
  /** The calendar date that quote states (YYYY-MM-DD). No time is inferred. */
  date: string;
  createdAt: Date;
}

export interface DeadlineConflictDoc {
  _id: ObjectId;
  userId: ObjectId;
  assignmentId: ObjectId;
  field: "due";
  claimId: ObjectId;
  /** Classroom's due date when the conflict was found, and its key (see dueKeyOf). */
  classroomDue: StoredDue | null;
  classroomDueKey: string;
  emailDate: string;
  status: "open" | "resolved" | "superseded";
  resolution: { choice: "classroom" | "email"; resolvedBy: "student"; resolvedAt: Date } | null;
  createdAt: Date;
  updatedAt: Date;
}
