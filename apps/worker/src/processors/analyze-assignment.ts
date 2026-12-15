import {
  AiEngineError,
  type AnalysisResult,
  type AnalyzeRequest,
  type AnalyzeSource,
  type EngineEvidence,
} from "@acadely/ai-client";
import {
  completeAnalysisRun,
  failAnalysisRun,
  getAssignment,
  listProcessedDocumentsWithText,
  recordAudit,
  requeueAnalysisRun,
  startAnalysisRun,
  type AnalysisResultInput,
  type AnalyzedSource,
  type AssignmentDoc,
  type DocumentDoc,
  type EvidenceInput,
} from "@acadely/database";
import type { AnalysisJob } from "@acadely/queue";
import { sha256 } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";

export interface AnalyzeDeps {
  db: Db;
  analyze: (req: AnalyzeRequest) => Promise<AnalysisResult>;
  now?: () => Date;
}

export type AnalyzeOutcome =
  | { status: "completed"; outcome: AnalysisResult["verification_status"]; applied: boolean }
  | { status: "skipped"; reason: "run_not_active" }
  | { status: "failed"; category: string }
  /** Temporary (model runtime down); the queue should retry. */
  | { status: "retry"; category: string };

const DESCRIPTION_ID = "description";
const DESCRIPTION_LABEL = "Classroom description";

/** Builds what the AI engine reads. Only text the student's sources actually contain. */
export function buildSources(
  a: AssignmentDoc,
  docs: DocumentDoc[],
): { request: AnalyzeSource[]; refs: AnalyzedSource[]; unread: string[] } {
  const request: AnalyzeSource[] = [];
  const refs: AnalyzedSource[] = [];
  const description = a.originalDescription ?? "";
  if (description.trim()) {
    request.push({
      id: DESCRIPTION_ID,
      label: DESCRIPTION_LABEL,
      kind: "description",
      text: description,
      pages: null,
    });
    refs.push({
      sourceId: DESCRIPTION_ID,
      sourceType: "coursework_description",
      label: DESCRIPTION_LABEL,
      contentHash: sha256(description),
      chars: description.length,
      sourceUrl: a.sourceMetadata.sourceUrl,
    });
  }
  for (const d of docs) {
    const id = d._id.toHexString();
    request.push({
      id,
      label: d.fileName,
      kind: "attachment",
      text: d.extractedText,
      pages: d.pages.map((p) => ({ page: p.page, char_start: p.charStart, char_end: p.charEnd })),
    });
    refs.push({
      sourceId: id,
      sourceType: "attachment",
      label: d.fileName,
      contentHash: sha256(d.extractedText),
      chars: d.extractedText.length,
      sourceUrl: null,
    });
  }
  // Classroom file attachments the student hasn't added (picked or uploaded): the analysis
  // says it didn't read them instead of pretending the description is everything.
  const shared = new Set(docs.map((d) => d.fileName.trim().toLowerCase()));
  const picked = new Set(docs.flatMap((d) => (d.driveFileId ? [d.driveFileId] : [])));
  const unread = a.materials
    .filter((m) => m.kind === "drive" && !(m.id && picked.has(m.id)))
    .map((m) => m.title ?? "Untitled Drive file")
    .filter((title) => !shared.has(title.trim().toLowerCase()));
  return { request, refs, unread };
}

function evidenceInput(e: EngineEvidence): EvidenceInput {
  return {
    sourceId: e.source_id,
    quote: e.quote,
    charStart: e.char_start,
    charEnd: e.char_end,
    page: e.page,
  };
}

export function toResultInput(r: AnalysisResult): AnalysisResultInput {
  return {
    outcome: r.verification_status,
    model: r.model,
    promptVersion: r.prompt_version,
    durationMs: r.duration_ms,
    proposedCount: r.proposed_count,
    rejectedCount: r.rejected_count,
    requirements: r.requirements.map((q) => ({
      text: q.text,
      type: q.type,
      verification: q.verification,
      evidence: q.evidence ? evidenceInput(q.evidence) : null,
      rejectionReason: q.rejection_reason,
    })),
    deadlineMentions: r.deadline_mentions.map(evidenceInput),
    ambiguities: r.ambiguities.map((a) => ({
      question: a.question,
      evidence: evidenceInput(a.evidence),
    })),
    missingFields: r.missing_fields,
    validation: r.validation,
    injectionFindings: r.injection_findings.map((f) => ({
      sourceId: f.source_id,
      quote: f.quote,
      pattern: f.pattern,
    })),
  };
}

/**
 * Runs one queued analysis. `finalAttempt` tells it whether a temporary failure should be
 * left for the queue to retry or recorded as failed.
 */
export async function runAnalysis(
  job: AnalysisJob,
  deps: AnalyzeDeps,
  finalAttempt: boolean,
): Promise<AnalyzeOutcome> {
  const { db } = deps;
  const now = () => deps.now?.() ?? new Date();
  const userId = new ObjectId(job.userId);
  const analysisId = new ObjectId(job.analysisId);

  const run = await startAnalysisRun(db, userId, analysisId, now());
  if (!run) return { status: "skipped", reason: "run_not_active" };

  const fail = async (category: string): Promise<AnalyzeOutcome> => {
    await failAnalysisRun(db, userId, analysisId, category, now());
    await recordAudit(db, {
      userId,
      action: "assignment.analysis_failed",
      actor: "agent",
      relatedEntityId: run.assignmentId,
      metadata: { category },
    });
    return { status: "failed", category };
  };

  const assignment = await getAssignment(db, userId, run.assignmentId);
  if (!assignment) return fail("assignment_missing");

  const docs = await listProcessedDocumentsWithText(db, userId, assignment._id);
  const sources = buildSources(assignment, docs);
  const request: AnalyzeRequest = {
    assignment_id: assignment._id.toHexString(),
    source_version_id: run.sourceVersionId.toHexString(),
    title: assignment.title,
    structured_due: assignment.due
      ? {
          date: assignment.due.date,
          time: assignment.due.time,
          timezone: assignment.due.timezone,
          instant: assignment.due.instant,
        }
      : null,
    sources: sources.request,
    unread_attachments: sources.unread,
  };

  let result: AnalysisResult;
  try {
    result = await deps.analyze(request);
  } catch (err) {
    if (!(err instanceof AiEngineError)) throw err;
    if (err.retryable && !finalAttempt) {
      await requeueAnalysisRun(db, userId, analysisId, err.category);
      return { status: "retry", category: err.category };
    }
    return fail(err.category);
  }

  const { appliedToAssignment } = await completeAnalysisRun(
    db,
    run,
    toResultInput(result),
    sources.refs,
    sources.unread,
    now(),
  );
  await recordAudit(db, {
    userId,
    action: "assignment.analyzed",
    actor: "agent",
    relatedEntityId: assignment._id,
    metadata: {
      outcome: result.verification_status,
      verified: result.requirements.filter((r) => r.verification === "verified").length,
      rejected: result.rejected_count,
      model: result.model,
      sourceVersion: run.sourceVersion,
      current: appliedToAssignment,
    },
  });
  return {
    status: "completed",
    outcome: result.verification_status,
    applied: appliedToAssignment,
  };
}
