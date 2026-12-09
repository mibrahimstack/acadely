import type { IndexDescription } from "mongodb";

/**
 * Collection catalogue from docs/database.md.
 * `userScoped` collections must always be queried with a userId filter.
 * Validators here are the Phase 1 baseline (required fields, ObjectId userId).
 * Each later phase tightens the validators of the collections it implements.
 */
export interface CollectionSpec {
  name: string;
  userScoped: boolean;
  required: readonly string[];
  indexes: readonly IndexDescription[];
  /** Index names from earlier phases that setup drops if they still exist. */
  retiredIndexes?: readonly string[];
}

const DAY_SECONDS = 24 * 60 * 60;
const OAUTH_STATE_TTL_SECONDS = 600;

function spec<const T extends CollectionSpec>(s: T): T {
  return s;
}

export const collections = {
  users: spec({
    name: "users",
    userScoped: false,
    required: ["email", "createdAt"],
    indexes: [{ key: { email: 1 }, unique: true, name: "email_unique" }],
  }),
  sessions: spec({
    name: "sessions",
    userScoped: true,
    required: ["userId", "sessionHash", "expiresAt"],
    indexes: [
      { key: { sessionHash: 1 }, unique: true, name: "sessionHash_unique" },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: "expiresAt_ttl" },
    ],
  }),
  oauthStates: spec({
    name: "oauthStates",
    userScoped: false,
    required: ["stateHash", "purpose", "createdAt"],
    indexes: [
      { key: { stateHash: 1 }, unique: true, name: "stateHash_unique" },
      { key: { createdAt: 1 }, expireAfterSeconds: OAUTH_STATE_TTL_SECONDS, name: "createdAt_ttl" },
    ],
  }),
  connectedAccounts: spec({
    name: "connectedAccounts",
    userScoped: true,
    required: ["userId", "provider", "providerAccountId", "connectionStatus"],
    indexes: [
      { key: { provider: 1, providerAccountId: 1 }, unique: true, name: "provider_account_unique" },
      { key: { userId: 1 }, name: "userId" },
    ],
  }),
  courses: spec({
    name: "courses",
    userScoped: true,
    required: ["userId", "provider", "providerCourseId", "name"],
    indexes: [
      {
        key: { userId: 1, provider: 1, providerCourseId: 1 },
        unique: true,
        name: "user_provider_course_unique",
      },
    ],
  }),
  assignments: spec({
    name: "assignments",
    userScoped: true,
    required: ["userId", "courseId", "provider", "providerAssignmentId", "title"],
    indexes: [
      {
        key: { userId: 1, provider: 1, providerAssignmentId: 1 },
        unique: true,
        name: "user_provider_assignment_unique",
      },
      { key: { userId: 1, "due.instant": 1 }, name: "user_due" },
      { key: { userId: 1, courseId: 1, status: 1 }, name: "user_course_status" },
      { key: { userId: 1, provider: 1, providerCourseId: 1 }, name: "user_provider_course" },
      { key: { title: "text" }, name: "title_text" },
    ],
  }),
  sourceVersions: spec({
    name: "sourceVersions",
    userScoped: true,
    required: ["userId", "entityId", "version", "contentHash", "retrievedAt"],
    indexes: [
      { key: { entityId: 1, version: 1 }, unique: true, name: "entity_version_unique" },
      { key: { entityId: 1, contentHash: 1 }, name: "entity_hash" },
      // Phase 8: recent deadline changes per student (notification scan).
      { key: { userId: 1, retrievedAt: -1 }, name: "user_retrieved" },
    ],
  }),
  assignmentAnalyses: spec({
    name: "assignmentAnalyses",
    userScoped: true,
    required: ["userId", "assignmentId", "sourceVersionId"],
    indexes: [
      { key: { assignmentId: 1, createdAt: -1 }, name: "assignment_created" },
      { key: { userId: 1, assignmentId: 1, runStatus: 1 }, name: "user_assignment_status" },
      // At most one queued/running analysis per assignment (`active` is unset when a run ends).
      {
        key: { assignmentId: 1 },
        unique: true,
        partialFilterExpression: { active: true },
        name: "assignment_active_unique",
      },
    ],
  }),
  assignmentRequirements: spec({
    name: "assignmentRequirements",
    userScoped: true,
    required: ["userId", "assignmentId", "requirementText", "verificationStatus"],
    indexes: [{ key: { assignmentId: 1, analysisId: 1 }, name: "assignment_analysis" }],
  }),
  sourceEvidence: spec({
    name: "sourceEvidence",
    userScoped: true,
    required: ["userId", "sourceType", "sourceId", "originalText", "contentHash"],
    indexes: [
      { key: { userId: 1, sourceId: 1 }, name: "user_source" },
      { key: { analysisId: 1 }, name: "analysis" },
    ],
  }),
  conflicts: spec({
    name: "conflicts",
    userScoped: true,
    required: ["userId", "assignmentId", "field", "status"],
    indexes: [
      { key: { userId: 1, assignmentId: 1, status: 1 }, name: "user_assignment_status" },
      // Phase 9: one conflict per email claim per Classroom due date (rescans can't duplicate).
      {
        key: { userId: 1, claimId: 1, classroomDueKey: 1 },
        unique: true,
        partialFilterExpression: { claimId: { $exists: true } },
        name: "user_claim_due_unique",
      },
    ],
  }),
  emailMessages: spec({
    name: "emailMessages",
    userScoped: true,
    required: ["userId", "providerMessageId", "outcome", "processedAt"],
    indexes: [
      {
        key: { userId: 1, providerMessageId: 1 },
        unique: true,
        name: "user_message_unique",
      },
    ],
  }),
  deadlineClaims: spec({
    name: "deadlineClaims",
    userScoped: true,
    required: ["userId", "assignmentId", "emailMessageId", "date", "createdAt"],
    indexes: [
      {
        key: { userId: 1, emailMessageId: 1, assignmentId: 1 },
        unique: true,
        name: "user_message_assignment_unique",
      },
      { key: { userId: 1, assignmentId: 1, receivedAt: -1 }, name: "user_assignment_received" },
    ],
  }),
  agentTasks: spec({
    name: "agentTasks",
    userScoped: true,
    required: ["userId", "assignmentId", "title", "status", "taskType"],
    indexes: [
      { key: { userId: 1, assignmentId: 1, status: 1 }, name: "user_assignment_status" },
      { key: { assignmentId: 1, planVersion: -1, order: 1 }, name: "assignment_plan_order" },
      { key: { executionId: 1 }, name: "execution" },
    ],
  }),
  documents: spec({
    name: "documents",
    userScoped: true,
    required: ["userId", "fileName", "fileType", "processingStatus"],
    indexes: [
      { key: { userId: 1, assignmentId: 1 }, name: "user_assignment" },
      { key: { userId: 1, sha256: 1 }, name: "user_sha256" },
    ],
  }),
  coursePosts: spec({
    name: "coursePosts",
    userScoped: true,
    required: ["userId", "courseId", "kind", "providerPostId", "contentHash", "sourceStatus"],
    indexes: [
      {
        key: { userId: 1, courseId: 1, kind: 1, providerPostId: 1 },
        unique: true,
        name: "user_course_post_unique",
      },
      { key: { userId: 1, courseId: 1, sourceStatus: 1 }, name: "user_course_status" },
    ],
  }),
  // Searchable passages of any stored source (assignment, course post, uploaded file).
  documentChunks: spec({
    name: "documentChunks",
    userScoped: true,
    required: ["userId", "sourceType", "sourceId", "sourceHash", "chunkIndex", "text"],
    indexes: [
      {
        key: { sourceType: 1, sourceId: 1, chunkIndex: 1 },
        unique: true,
        name: "source_chunk_unique",
      },
      { key: { userId: 1, courseId: 1 }, name: "user_course" },
    ],
    // Phase 1 keyed chunks by documentId; Phase 7 chunks any source type.
    retiredIndexes: ["document_chunk_unique"],
  }),
  notifications: spec({
    name: "notifications",
    userScoped: true,
    required: ["userId", "type", "title", "idempotencyKey", "createdAt"],
    indexes: [
      { key: { userId: 1, idempotencyKey: 1 }, unique: true, name: "user_idempotency_unique" },
      { key: { userId: 1, readAt: 1, createdAt: -1 }, name: "user_unread" },
    ],
  }),
  agentExecutions: spec({
    name: "agentExecutions",
    userScoped: true,
    required: ["userId", "workflowId", "executionStatus", "startedAt"],
    indexes: [
      { key: { userId: 1, startedAt: -1 }, name: "user_started" },
      { key: { threadId: 1 }, name: "threadId" },
      { key: { assignmentId: 1, startedAt: -1 }, name: "assignment_started" },
      // At most one queued/running/waiting planning run per assignment.
      {
        key: { assignmentId: 1 },
        unique: true,
        partialFilterExpression: { active: true },
        name: "assignment_active_unique",
      },
    ],
  }),
  approvalRequests: spec({
    name: "approvalRequests",
    userScoped: true,
    required: ["userId", "executionId", "action", "status"],
    indexes: [
      { key: { userId: 1, status: 1 }, name: "user_status" },
      // One decision point per run, so a retried worker step can't ask twice.
      { key: { executionId: 1 }, unique: true, name: "execution_unique" },
    ],
  }),
  syncRuns: spec({
    name: "syncRuns",
    userScoped: true,
    required: ["userId", "connectedAccountId", "startedAt", "status"],
    indexes: [
      { key: { userId: 1, startedAt: -1 }, name: "user_started" },
      { key: { startedAt: 1 }, expireAfterSeconds: 90 * DAY_SECONDS, name: "startedAt_ttl_90d" },
    ],
  }),
  conversations: spec({
    name: "conversations",
    userScoped: true,
    required: ["userId", "createdAt"],
    indexes: [
      { key: { userId: 1, createdAt: -1 }, name: "user_created" },
      { key: { userId: 1, updatedAt: -1 }, name: "user_updated" },
    ],
  }),
  messages: spec({
    name: "messages",
    userScoped: true,
    required: ["userId", "conversationId", "role", "createdAt"],
    indexes: [{ key: { conversationId: 1, createdAt: 1 }, name: "conversation_created" }],
  }),
  auditLogs: spec({
    name: "auditLogs",
    userScoped: true,
    required: ["userId", "action", "actor", "timestamp"],
    indexes: [
      { key: { userId: 1, timestamp: -1 }, name: "user_timestamp" },
      { key: { timestamp: 1 }, expireAfterSeconds: 365 * DAY_SECONDS, name: "timestamp_ttl_1y" },
    ],
  }),
} as const;

export type CollectionName = keyof typeof collections;
export const collectionSpecs: readonly CollectionSpec[] = Object.values(collections);
