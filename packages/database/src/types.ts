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
  preferences: UserPreferences;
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

export type OAuthPurpose = "signin" | "reconnect";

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
    "pending" | "analyzed" | "needs_clarification" | "conflict" | "validation_failed";
  sourceStatus: "available" | "unavailable";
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
