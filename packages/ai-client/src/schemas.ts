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
  verification_status: z.enum(["analyzed", "needs_clarification", "validation_failed"]),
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
