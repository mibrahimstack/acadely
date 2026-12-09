import type { z } from "zod";
import {
  analysisResultSchema,
  answerResultSchema,
  emailDeadlinesResultSchema,
  indexInfoSchema,
  indexSourceResultSchema,
  parseResponseSchema,
  planRunResultSchema,
  type AnswerRequest,
  type AnswerResult,
  type EmailDeadlinesRequest,
  type EmailDeadlinesResult,
  type IndexInfo,
  type IndexSourceRequest,
  type IndexSourceResult,
  type AnalysisResult,
  type AnalyzeRequest,
  type ParseResponse,
  type PlanResumeRequest,
  type PlanRunRequest,
  type PlanRunResult,
} from "./schemas";

/**
 * A failed AI engine call. `category` is safe to store and show (no content); `retryable`
 * says whether trying again later can help (engine or model runtime temporarily down).
 */
export class AiEngineError extends Error {
  constructor(
    readonly category: string,
    readonly retryable: boolean,
    message: string,
  ) {
    super(message);
    this.name = "AiEngineError";
  }
}

export interface AiEngineClientOptions {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
}

/** Parsing is quick; analysis runs a local model on a CPU and can take minutes. */
const PARSE_TIMEOUT_MS = 60_000;
const ANALYZE_TIMEOUT_MS = 11 * 60_000; // engine's own model timeout is 10 minutes
const INDEX_TIMEOUT_MS = 5 * 60_000; // a long upload is embedded in batches on a CPU

async function errorFrom(res: Response): Promise<AiEngineError> {
  let code: string | undefined;
  let message: string | undefined;
  try {
    const body = (await res.json()) as { detail?: { code?: unknown; message?: unknown } };
    if (typeof body.detail?.code === "string") code = body.detail.code;
    if (typeof body.detail?.message === "string") message = body.detail.message;
  } catch {
    // not JSON; fall through to the status-based category
  }
  const msg = message ?? `AI engine responded ${res.status}`;
  switch (res.status) {
    case 401:
      return new AiEngineError(
        "ai_engine_auth",
        false,
        "The AI engine rejected the service token.",
      );
    case 413:
      return new AiEngineError("file_too_large", false, msg);
    case 422:
      return new AiEngineError(code ?? "invalid_request", false, msg);
    case 502:
      return new AiEngineError(code ?? "llm_bad_output", true, msg);
    case 503:
      return new AiEngineError(code ?? "llm_unavailable", true, msg);
    default:
      return new AiEngineError(code ?? "ai_engine_error", res.status >= 500, msg);
  }
}

export function createAiEngineClient(opts: AiEngineClientOptions) {
  const doFetch = opts.fetch ?? fetch;
  const url = (path: string) => new URL(path, opts.baseUrl).toString();

  async function call(path: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
    let res: Response;
    try {
      res = await doFetch(url(path), {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${opts.token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof DOMException && err.name === "TimeoutError";
      return Promise.reject(
        new AiEngineError(
          timedOut ? "ai_engine_timeout" : "ai_engine_unreachable",
          true,
          timedOut ? "The AI engine didn't answer in time." : "The AI engine isn't reachable.",
        ),
      );
    }
    if (!res.ok) throw await errorFrom(res);
    return res.json();
  }

  function validated<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new AiEngineError(
        "ai_engine_bad_response",
        false,
        "The AI engine returned an unexpected response (version mismatch?).",
      );
    return parsed.data;
  }

  return {
    /** Extracts text from PDF, DOCX or plain-text bytes. The type is detected by the engine. */
    async parse(bytes: Uint8Array): Promise<ParseResponse> {
      const body = await call(
        "/v1/parse",
        {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: bytes as NonNullable<RequestInit["body"]>,
        },
        PARSE_TIMEOUT_MS,
      );
      return validated(parseResponseSchema, body);
    },

    /** Runs quote-backed extraction and deterministic validation. */
    async analyze(req: AnalyzeRequest): Promise<AnalysisResult> {
      const body = await call(
        "/v1/analysis/run",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        ANALYZE_TIMEOUT_MS,
      );
      return validated(analysisResultSchema, body);
    },

    /**
     * Starts a planning run, or continues it from its checkpoint when called again with the
     * same thread id (after a failure). A paused run is reported as "interrupted".
     */
    async planRun(req: PlanRunRequest): Promise<PlanRunResult> {
      const body = await call(
        "/v1/agent/plan/run",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        ANALYZE_TIMEOUT_MS,
      );
      return validated(planRunResultSchema, body);
    },

    /** Continues a paused planning run with the student's decision. */
    async planResume(req: PlanResumeRequest): Promise<PlanRunResult> {
      const body = await call(
        "/v1/agent/plan/resume",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        ANALYZE_TIMEOUT_MS,
      );
      return validated(planRunResultSchema, body);
    },

    /** The embedding model the engine indexes with (null: retrieval not configured). */
    async indexInfo(): Promise<IndexInfo> {
      const body = await call("/v1/index/info", { method: "GET" }, PARSE_TIMEOUT_MS);
      return validated(indexInfoSchema, body);
    },

    /** Chunks, embeds and stores one source, replacing its earlier passages. */
    async indexSource(req: IndexSourceRequest): Promise<IndexSourceResult> {
      const body = await call(
        "/v1/index/source",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        INDEX_TIMEOUT_MS,
      );
      return validated(indexSourceResultSchema, body);
    },

    /** Removes one source's passages, or all of the user's when sourceId is null. */
    async indexDelete(userId: string, sourceId: string | null): Promise<void> {
      await call(
        "/v1/index/delete",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ user_id: userId, source_id: sourceId }),
        },
        PARSE_TIMEOUT_MS,
      );
    },

    /** A grounded answer from the student's own passages, or the "not in your materials" reply. */
    async answer(req: AnswerRequest): Promise<AnswerResult> {
      const body = await call(
        "/v1/assistant/answer",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        ANALYZE_TIMEOUT_MS,
      );
      return validated(answerResultSchema, body);
    },

    /** Deadlines a school email states for the given assignments, each backed by two quotes. */
    async emailDeadlines(req: EmailDeadlinesRequest): Promise<EmailDeadlinesResult> {
      const body = await call(
        "/v1/email/deadlines",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(req),
        },
        ANALYZE_TIMEOUT_MS,
      );
      return validated(emailDeadlinesResultSchema, body);
    },
  };
}

export type AiEngineClient = ReturnType<typeof createAiEngineClient>;
