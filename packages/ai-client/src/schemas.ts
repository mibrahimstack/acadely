/**
 * Contracts of the AI engine's internal API (services/ai-engine/app/schemas/analysis.py and
 * app/api/analysis.py). Responses are validated here, so a mismatched engine version fails
 * loudly instead of storing malformed data.
 */
import { z } from "zod";

export const requirementTypes = [
  "deliverable",
  "format",
  "constraint",
  "grading_criterion",
  "deadline",
  "language",
  "resource",
  "other",
] as const;

const pageSpan = z.object({
  page: z.number().int().min(1),
  char_start: z.number().int().min(0),
  char_end: z.number().int().min(0),
});
export type PageSpan = z.infer<typeof pageSpan>;

export const parseResponseSchema = z.object({
  status: z.enum(["processed", "unsupported", "failed"]),
  kind: z.enum(["pdf", "docx", "txt", "unknown"]),
  text: z.string(),
  pages: z.array(pageSpan),
  reason: z.string().nullable(),
  truncated: z.boolean(),
});
export type ParseResponse = z.infer<typeof parseResponseSchema>;

export interface AnalyzeSource {
  id: string;
  label: string;
  kind: "description" | "attachment";
  text: string;
  pages: PageSpan[] | null;
}

export interface AnalyzeRequest {
  assignment_id: string;
  source_version_id: string;
  title: string;
  structured_due: {
    date: string;
    time: string | null;
    timezone: string;
    instant: string | null;
  } | null;
  sources: AnalyzeSource[];
  unread_attachments: string[];
  /** Overrides the engine's AI_MODEL. */
  model?: string;
}

const evidence = z.object({
  source_id: z.string(),
  source_label: z.string(),
  quote: z.string(),
  char_start: z.number().int().min(0),
  char_end: z.number().int().min(0),
  page: z.number().int().nullable(),
});
export type EngineEvidence = z.infer<typeof evidence>;

export const analysisResultSchema = z.object({
  assignment_id: z.string(),
  source_version_id: z.string(),
  verification_status: z.enum([
    "analyzed",
    "needs_clarification",
    "no_instructions",
    "validation_failed",
  ]),
  requirements: z.array(
    z.object({
      text: z.string(),
      type: z.enum(requirementTypes),
      verification: z.enum(["verified", "rejected"]),
      evidence: evidence.nullable(),
      rejection_reason: z.string().nullable(),
    }),
  ),
  deadline_mentions: z.array(evidence),
  ambiguities: z.array(z.object({ question: z.string(), evidence })),
  missing_fields: z.array(
    z.object({ field: z.string(), label: z.string(), explanation: z.string() }),
  ),
  validation: z.array(
    z.object({
      name: z.string(),
      status: z.enum(["passed", "warning", "failed"]),
      detail: z.string(),
    }),
  ),
  injection_findings: z.array(
    z.object({
      source_id: z.string(),
      source_label: z.string(),
      quote: z.string(),
      pattern: z.string(),
    }),
  ),
  model: z.string(),
  prompt_version: z.string(),
  duration_ms: z.number().int().min(0),
  proposed_count: z.number().int().min(0),
  rejected_count: z.number().int().min(0),
});
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

// ---------------------------------------------------------------- planning agent (Phase 6)

type RequirementType =
  | "deliverable"
  | "format"
  | "constraint"
  | "grading_criterion"
  | "deadline"
  | "language"
  | "resource"
  | "other";

export interface PlanRunRequest {
  thread_id: string;
  user_id: string;
  assignment_id: string;
  title: string;
  requirements: { id: string; text: string; type: RequirementType }[];
  existing_plan: { tasks: number; done: number } | null;
}

export interface PlanResumeRequest {
  thread_id: string;
  user_id: string;
  decision: "approved" | "rejected";
}

export const planRunResultSchema = z.object({
  thread_id: z.string(),
  status: z.enum(["succeeded", "interrupted", "kept_existing"]),
  tasks: z.array(
    z.object({
      title: z.string().min(1),
      requirement_ids: z.array(z.string()),
      depends_on: z.array(z.number().int().min(0)),
      task_type: z.enum(["required", "suggestion"]),
      origin: z.enum(["model", "coverage"]),
    }),
  ),
  approval: z
    .object({
      kind: z.literal("replace_plan"),
      message: z.string(),
      done: z.number().int().min(0),
      total: z.number().int().min(0),
      new_tasks: z.number().int().min(0),
    })
    .nullable(),
  steps: z.array(z.object({ node: z.string(), summary: z.string(), ms: z.number().int().min(0) })),
  notes: z.array(z.string()),
  model: z.string(),
  prompt_version: z.string(),
});
export type PlanRunResult = z.infer<typeof planRunResultSchema>;

// ---------------------------------------------------------------- retrieval (Phase 7)

export const indexInfoSchema = z.object({ embedding_model: z.string().nullable() });
export type IndexInfo = z.infer<typeof indexInfoSchema>;

export type IndexSourceType = "assignment" | "course_post" | "document";

export interface IndexSourceRequest {
  user_id: string;
  source_type: IndexSourceType;
  source_id: string;
  course_id: string | null;
  assignment_id: string | null;
  label: string;
  text: string;
  pages: { page: number; char_start: number; char_end: number }[];
}

export const indexSourceResultSchema = z.object({
  embedding_model: z.string(),
  chunks: z.array(
    z.object({
      index: z.number().int().min(0),
      text: z.string(),
      char_start: z.number().int().min(0),
      char_end: z.number().int().min(0),
      page: z.number().int().min(1).nullable(),
    }),
  ),
});
export type IndexSourceResult = z.infer<typeof indexSourceResultSchema>;

export interface AnswerRequest {
  user_id: string;
  question: string;
  course_id: string | null;
  /** The student's local date (YYYY-MM-DD), so dated announcements aren't read as current. */
  today?: string;
}

export const answerCitationSchema = z.object({
  source_type: z.enum(["assignment", "course_post", "document"]),
  source_id: z.string(),
  chunk_index: z.number().int().min(0),
  label: z.string(),
  quote: z.string(),
  char_start: z.number().int().min(0),
  char_end: z.number().int().min(0),
  page: z.number().int().min(1).nullable(),
  course_id: z.string().nullable(),
  assignment_id: z.string().nullable(),
  score: z.number(),
});
export type AnswerCitation = z.infer<typeof answerCitationSchema>;

export const answerResultSchema = z.object({
  status: z.enum(["answered", "not_in_materials"]),
  message: z.string(),
  segments: z.array(z.object({ text: z.string(), citations: z.array(answerCitationSchema) })),
  retrieved: z.number().int().min(0),
  rejected_citations: z.number().int().min(0),
  model: z.string().nullable(),
  embedding_model: z.string(),
  prompt_version: z.string(),
  duration_ms: z.number().int().min(0),
});
export type AnswerResult = z.infer<typeof answerResultSchema>;

// ---------------------------------------------------------------- email deadlines (Phase 9)

export interface EmailDeadlinesRequest {
  subject: string;
  plain: string | null;
  html: string | null;
  /** The date the email arrived (YYYY-MM-DD); a date written without a year is read near it. */
  received_on: string;
  assignments: { id: string; title: string; course: string | null }[];
}

export const emailDeadlinesResultSchema = z.object({
  outcome: z.enum(["deadline_found", "no_deadline", "no_date"]),
  claims: z.array(
    z.object({
      assignment_id: z.string(),
      assignment_quote: z.string(),
      deadline_quote: z.string(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  ),
  proposed_count: z.number().int().min(0),
  rejected: z.record(z.string(), z.number().int().min(0)),
  injection_flagged: z.boolean(),
  truncated: z.boolean(),
  model: z.string().nullable(),
  prompt_version: z.string(),
  duration_ms: z.number().int().min(0),
});
export type EmailDeadlinesResult = z.infer<typeof emailDeadlinesResultSchema>;
