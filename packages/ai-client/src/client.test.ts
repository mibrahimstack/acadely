import { describe, expect, it } from "vitest";
import { AiEngineError, createAiEngineClient } from "./client";
import type { AnalysisResult } from "./schemas";

const TOKEN = "t".repeat(40);

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init: init ?? {} });
    return handler(url, init ?? {});
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const result: AnalysisResult = {
  assignment_id: "a1",
  source_version_id: "v1",
  verification_status: "analyzed",
  requirements: [
    {
      text: "Use Python",
      type: "language",
      verification: "verified",
      evidence: {
        source_id: "description",
        source_label: "Classroom description",
        quote: "in Python",
        char_start: 10,
        char_end: 19,
        page: null,
      },
      rejection_reason: null,
    },
  ],
  deadline_mentions: [],
  ambiguities: [],
  missing_fields: [],
  validation: [{ name: "Evidence", status: "passed", detail: "ok" }],
  injection_findings: [],
  model: "qwen3:1.7b",
  prompt_version: "extract-v1",
  duration_ms: 1200,
  proposed_count: 1,
  rejected_count: 0,
};

const request = {
  assignment_id: "a1",
  source_version_id: "v1",
  title: "Lab",
  structured_due: null,
  sources: [],
  unread_attachments: [],
};

describe("AI engine client", () => {
  it("sends the service token and validates the analysis result", async () => {
    const f = fakeFetch(() => json(200, result));
    const client = createAiEngineClient({
      baseUrl: "http://engine:8000",
      token: TOKEN,
      fetch: f.fn,
    });
    await expect(client.analyze(request)).resolves.toEqual(result);
    expect(f.calls[0]?.url).toBe("http://engine:8000/v1/analysis/run");
    expect((f.calls[0]?.init.headers as Record<string, string>).authorization).toBe(
      `Bearer ${TOKEN}`,
    );
  });

  it("rejects a response that doesn't match the contract", async () => {
    const f = fakeFetch(() => json(200, { ...result, requirements: [{ text: "x" }] }));
    const client = createAiEngineClient({ baseUrl: "http://e", token: TOKEN, fetch: f.fn });
    await expect(client.analyze(request)).rejects.toMatchObject({
      category: "ai_engine_bad_response",
      retryable: false,
    });
  });

  it.each([
    [503, { detail: { code: "llm_unavailable", message: "down" } }, "llm_unavailable", true],
    [502, { detail: { code: "llm_bad_output", message: "bad" } }, "llm_bad_output", true],
    [
      422,
      { detail: { code: "model_not_configured", message: "set AI_MODEL" } },
      "model_not_configured",
      false,
    ],
    [401, { detail: { code: "UNAUTHENTICATED" } }, "ai_engine_auth", false],
    [500, "not json", "ai_engine_error", true],
  ])("maps HTTP %i to a category", async (status, body, category, retryable) => {
    const f = fakeFetch(() =>
      typeof body === "string" ? new Response(body, { status }) : json(status, body),
    );
    const client = createAiEngineClient({ baseUrl: "http://e", token: TOKEN, fetch: f.fn });
    const err = await client.analyze(request).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiEngineError);
    expect(err).toMatchObject({ category, retryable });
  });

  it("reports an unreachable engine as retryable", async () => {
    const f = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const client = createAiEngineClient({ baseUrl: "http://e", token: TOKEN, fetch: f.fn });
    await expect(client.parse(new Uint8Array([1]))).rejects.toMatchObject({
      category: "ai_engine_unreachable",
      retryable: true,
    });
  });

  it("parses documents from raw bytes", async () => {
    const f = fakeFetch(() =>
      json(200, {
        status: "processed",
        kind: "txt",
        text: "hello",
        pages: [],
        reason: null,
        truncated: false,
      }),
    );
    const client = createAiEngineClient({ baseUrl: "http://e", token: TOKEN, fetch: f.fn });
    await expect(client.parse(new TextEncoder().encode("hello"))).resolves.toMatchObject({
      status: "processed",
      text: "hello",
    });
    expect(f.calls[0]?.url).toBe("http://e/v1/parse");
  });
});
