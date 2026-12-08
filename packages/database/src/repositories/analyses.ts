import { ObjectId, type Db } from "mongodb";
import type {
  AnalysisOutcome,
  AnalysisSourceRef,
  AssignmentAnalysisDoc,
  AssignmentDoc,
  AssignmentRequirementDoc,
  RequirementTypeValue,
  SourceEvidenceDoc,
} from "../types";

const analyses = (db: Db) => db.collection<AssignmentAnalysisDoc>("assignmentAnalyses");
const requirements = (db: Db) => db.collection<AssignmentRequirementDoc>("assignmentRequirements");
const evidence = (db: Db) => db.collection<SourceEvidenceDoc>("sourceEvidence");
const assignments = (db: Db) => db.collection<AssignmentDoc>("assignments");

function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;
}

/**
 * Creates a queued run, or returns the one already queued/running for this assignment
 * (at most one active run per assignment, enforced by a partial unique index on `active`).
 */
export async function createAnalysisRun(
  db: Db,
  args: { assignment: AssignmentDoc; trigger: AssignmentAnalysisDoc["trigger"]; now?: Date },
): Promise<{ run: AssignmentAnalysisDoc; created: boolean }> {
  const { assignment: a, trigger } = args;
  const now = args.now ?? new Date();
  const doc: AssignmentAnalysisDoc = {
    _id: new ObjectId(),
    userId: a.userId,
    assignmentId: a._id,
    sourceVersionId: a.currentSourceVersionId,
    sourceVersion: a.sourceVersion,
    trigger,
    runStatus: "queued",
    active: true,
    outcome: null,
    model: null,
    promptVersion: null,
    sources: [],
    unreadAttachments: [],
    ambiguities: [],
    deadlineEvidenceIds: [],
    missingFields: [],
    validation: [],
    injectionFindings: [],
    proposedCount: 0,
    rejectedCount: 0,
    durationMs: null,
    errorCategory: null,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
  };
  try {
    await analyses(db).insertOne(doc);
    return { run: doc, created: true };
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const existing = await analyses(db).findOne({
      assignmentId: a._id,
      userId: a.userId,
      active: true,
    });
    if (!existing) throw err; // finished between our insert and lookup; caller may retry
    return { run: existing, created: false };
  }
}

/** Marks a run as running. Returns null if it no longer exists or already finished. */
export function startAnalysisRun(
  db: Db,
  userId: ObjectId,
  analysisId: ObjectId,
  now = new Date(),
): Promise<AssignmentAnalysisDoc | null> {
  return analyses(db).findOneAndUpdate(
    { _id: analysisId, userId, active: true },
    { $set: { runStatus: "running", startedAt: now, errorCategory: null } },
    { returnDocument: "after" },
  );
}

/** A temporary failure: the job will be retried, so the run goes back to "queued". */
export async function requeueAnalysisRun(
  db: Db,
  userId: ObjectId,
  analysisId: ObjectId,
  errorCategory: string,
): Promise<void> {
  await analyses(db).updateOne(
    { _id: analysisId, userId, active: true },
    { $set: { runStatus: "queued", errorCategory } },
  );
}

export async function failAnalysisRun(
  db: Db,
  userId: ObjectId,
  analysisId: ObjectId,
  errorCategory: string,
  now = new Date(),
): Promise<void> {
  await analyses(db).updateOne(
    { _id: analysisId, userId, active: true },
    {
      $set: { runStatus: "failed", errorCategory, finishedAt: now },
      $unset: { active: "" },
    },
  );
}

/** A source span as returned by the AI engine, already verified to exist in the source. */
export interface EvidenceInput {
  sourceId: string;
  quote: string;
  charStart: number;
  charEnd: number;
  page: number | null;
}

export interface AnalysisResultInput {
  outcome: AnalysisOutcome;
  model: string;
  promptVersion: string;
  durationMs: number;
  proposedCount: number;
  rejectedCount: number;
  requirements: {
    text: string;
    type: RequirementTypeValue;
    verification: "verified" | "rejected";
    evidence: EvidenceInput | null;
    rejectionReason: string | null;
  }[];
  deadlineMentions: EvidenceInput[];
  ambiguities: { question: string; evidence: EvidenceInput }[];
  missingFields: AssignmentAnalysisDoc["missingFields"];
  validation: AssignmentAnalysisDoc["validation"];
  injectionFindings: { sourceId: string; quote: string; pattern: string }[];
}

/** What the worker sent for analysis; evidence offsets refer to these texts. */
export interface AnalyzedSource extends AnalysisSourceRef {
  sourceUrl: string | null;
}

/**
 * Stores a finished analysis: evidence spans, requirements, and the run summary. The
 * assignment's verification status changes only if the analysis is for its current version
 * (a sync may have brought a newer version while the model was running).
 */
export async function completeAnalysisRun(
  db: Db,
  run: AssignmentAnalysisDoc,
  result: AnalysisResultInput,
  sources: AnalyzedSource[],
  unreadAttachments: string[],
  now = new Date(),
): Promise<{ appliedToAssignment: boolean }> {
  const byId = new Map(sources.map((s) => [s.sourceId, s]));
  const evidenceDocs: SourceEvidenceDoc[] = [];
  const toEvidence = (e: EvidenceInput): ObjectId => {
    const src = byId.get(e.sourceId);
    if (!src) throw new Error(`Evidence refers to an unknown source: ${e.sourceId}`);
    const id = new ObjectId();
    evidenceDocs.push({
      _id: id,
      userId: run.userId,
      assignmentId: run.assignmentId,
      analysisId: run._id,
      sourceType: src.sourceType,
      sourceId: src.sourceId,
      sourceLabel: src.label,
      sourceVersionId: run.sourceVersionId,
      sourceUrl: src.sourceUrl,
      originalText: e.quote,
      charStart: e.charStart,
      charEnd: e.charEnd,
      pageNumber: e.page,
      retrievedAt: now,
      contentHash: src.contentHash,
    });
    return id;
  };

  const requirementDocs: AssignmentRequirementDoc[] = result.requirements.map((r, order) => ({
    _id: new ObjectId(),
    userId: run.userId,
    assignmentId: run.assignmentId,
    analysisId: run._id,
    order,
    requirementText: r.text,
    requirementType: r.type,
    sourceEvidenceId: r.evidence ? toEvidence(r.evidence) : null,
    extractionMethod: "llm_quoted",
    verificationStatus: r.verification,
    rejectionReason: r.rejectionReason,
    isOptionalSuggestion: false,
    createdAt: now,
  }));
  const ambiguities = result.ambiguities.map((a) => ({
    question: a.question,
    evidenceId: toEvidence(a.evidence),
  }));
  const deadlineEvidenceIds = result.deadlineMentions.map(toEvidence);

  if (evidenceDocs.length) await evidence(db).insertMany(evidenceDocs);
  if (requirementDocs.length) await requirements(db).insertMany(requirementDocs);

  const res = await analyses(db).updateOne(
    { _id: run._id, userId: run.userId, active: true },
    {
      $set: {
        runStatus: "completed",
        outcome: result.outcome,
        model: result.model,
        promptVersion: result.promptVersion,
        sources: sources.map(({ sourceId, sourceType, label, contentHash, chars }) => ({
          sourceId,
          sourceType,
          label,
          contentHash,
          chars,
        })),
        unreadAttachments,
        ambiguities,
        deadlineEvidenceIds,
        missingFields: result.missingFields,
        validation: result.validation,
        injectionFindings: result.injectionFindings.map((f) => ({
          sourceLabel: byId.get(f.sourceId)?.label ?? f.sourceId,
          quote: f.quote,
          pattern: f.pattern,
        })),
        proposedCount: result.proposedCount,
        rejectedCount: result.rejectedCount,
        durationMs: result.durationMs,
        errorCategory: null,
        finishedAt: now,
      },
      $unset: { active: "" },
    },
  );
  if (res.matchedCount === 0) return { appliedToAssignment: false };

  const applied = await assignments(db).updateOne(
    { _id: run.assignmentId, userId: run.userId, currentSourceVersionId: run.sourceVersionId },
    { $set: { verificationStatus: result.outcome, updatedAt: now } },
  );
  return { appliedToAssignment: applied.matchedCount === 1 };
}

export interface StoredAnalysis {
  run: AssignmentAnalysisDoc;
  requirements: AssignmentRequirementDoc[];
  evidence: Map<string, SourceEvidenceDoc>;
}

/**
 * The newest run in any state (for status display) and the newest completed run with its
 * requirements and evidence (for the result).
 */
export async function getAssignmentAnalysis(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<{ latestRun: AssignmentAnalysisDoc | null; completed: StoredAnalysis | null }> {
  const [latestRun, lastCompleted] = await Promise.all([
    analyses(db).find({ userId, assignmentId }).sort({ createdAt: -1, _id: -1 }).limit(1).next(),
    analyses(db)
      .find({ userId, assignmentId, runStatus: "completed" })
      .sort({ createdAt: -1, _id: -1 })
      .limit(1)
      .next(),
  ]);
  if (!lastCompleted) return { latestRun, completed: null };
  const [reqs, ev] = await Promise.all([
    requirements(db).find({ userId, analysisId: lastCompleted._id }).sort({ order: 1 }).toArray(),
    evidence(db).find({ userId, analysisId: lastCompleted._id }).toArray(),
  ]);
  return {
    latestRun,
    completed: {
      run: lastCompleted,
      requirements: reqs,
      evidence: new Map(ev.map((e) => [e._id.toHexString(), e])),
    },
  };
}

/** The verified requirements of one analysis, in order (what a plan may be built from). */
export function listVerifiedRequirements(
  db: Db,
  userId: ObjectId,
  analysisId: ObjectId,
): Promise<AssignmentRequirementDoc[]> {
  return requirements(db)
    .find({ userId, analysisId, verificationStatus: "verified" })
    .sort({ order: 1 })
    .toArray();
}
