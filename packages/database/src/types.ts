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

export type SyncStatus = "running" | "succeeded" | "failed";

export interface SyncRunDoc {
  _id: ObjectId;
  userId: ObjectId;
  connectedAccountId: ObjectId;
  provider: "google_classroom";
  scope: "courses";
  trigger: "signin" | "student" | "schedule";
  status: SyncStatus;
  startedAt: Date;
  finishedAt: Date | null;
  counts: { courses: number; created: number; updated: number; unavailable: number } | null;
  errorCategory: string | null;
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
