import "server-only";
import { AiEngineError, type AnswerResult } from "@acadely/ai-client";
import {
  addMessage,
  getSourceChunk,
  type ChunkSourceType,
  type ConversationDoc,
  type CoursePostDoc,
  type MessageDoc,
  type StoredCitation,
} from "@acadely/database";
import type {
  AssistantCitation,
  AssistantConversation,
  AssistantMessage,
} from "@acadely/shared-types";
import { ObjectId, type Db } from "mongodb";
import { aiEngine } from "./analysis";

export const NOT_IN_MATERIALS =
  "I couldn't find this in your materials. Check the course page or ask your instructor.";

/**
 * Second check, on our side of the boundary: a citation is kept only if its chunk is stored
 * for this student and the quote is exactly the source text at the cited offsets.
 */
async function resolveCitations(
  db: Db,
  userId: ObjectId,
  answer: AnswerResult,
): Promise<{ text: string; citations: StoredCitation[] }[]> {
  const segments: { text: string; citations: StoredCitation[] }[] = [];
  for (const seg of answer.segments) {
    const citations: StoredCitation[] = [];
    for (const c of seg.citations) {
      if (!ObjectId.isValid(c.source_id)) continue;
      const sourceId = new ObjectId(c.source_id);
      const chunk = await getSourceChunk(
        db,
        userId,
        c.source_type as ChunkSourceType,
        sourceId,
        c.chunk_index,
      );
      if (!chunk) continue;
      const inChunk = chunk.text.slice(
        c.char_start - chunk.charStart,
        c.char_end - chunk.charStart,
      );
      if (c.char_start < chunk.charStart || c.char_end > chunk.charEnd || inChunk !== c.quote)
        continue;
      citations.push({
        sourceType: chunk.sourceType,
        sourceId,
        chunkIndex: chunk.chunkIndex,
        label: chunk.label,
        quote: c.quote,
        charStart: c.char_start,
        charEnd: c.char_end,
        page: chunk.page,
        courseId: chunk.courseId,
        assignmentId: chunk.assignmentId,
      });
    }
    if (citations.length > 0) segments.push({ text: seg.text, citations });
  }
  return segments;
}

/** Asks the engine, verifies its citations, and stores the student's and assistant's messages. */
/** YYYY-MM-DD in the student's time zone. */
function localDate(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
}

export async function ask(
  db: Db,
  conversation: ConversationDoc,
  question: string,
  timezone: string,
): Promise<{ student: MessageDoc; assistant: MessageDoc }> {
  const base = { userId: conversation.userId, conversationId: conversation._id };
  const empty = {
    segments: [],
    error: null,
    model: null,
    embeddingModel: null,
    promptVersion: null,
    durationMs: null,
  };
  const student = await addMessage(db, {
    ...base,
    role: "student",
    text: question,
    status: null,
    ...empty,
  });
  let reply: Omit<MessageDoc, "_id" | "createdAt" | "userId" | "conversationId" | "role">;
  try {
    const answer = await aiEngine().answer({
      user_id: conversation.userId.toHexString(),
      question,
      course_id: conversation.courseId?.toHexString() ?? null,
      today: localDate(timezone),
    });
    const segments =
      answer.status === "answered" ? await resolveCitations(db, conversation.userId, answer) : [];
    const answered = segments.length > 0;
    reply = {
      text: answered ? segments.map((s) => s.text).join(" ") : NOT_IN_MATERIALS,
      status: answered ? "answered" : "not_in_materials",
      segments,
      error: null,
      model: answer.model,
      embeddingModel: answer.embedding_model,
      promptVersion: answer.prompt_version,
      durationMs: answer.duration_ms,
    };
  } catch (err) {
    const category = err instanceof AiEngineError ? err.category : "internal_error";
    reply = { ...empty, text: failureText(category), status: "failed", error: category };
  }
  const assistant = await addMessage(db, { ...base, role: "assistant", ...reply });
  return { student, assistant };
}

function failureText(category: string): string {
  switch (category) {
    case "embedding_model_not_configured":
    case "model_not_configured":
      return "The assistant isn't set up yet: no local model is configured.";
    case "model_not_installed":
      return "The assistant's local model isn't installed.";
    case "ai_engine_timeout":
      return "The assistant took too long to answer. Try again.";
    default:
      return "The assistant is unavailable right now. Try again shortly.";
  }
}

export function conversationView(c: ConversationDoc): AssistantConversation {
  return {
    id: c._id.toHexString(),
    title: c.title,
    courseId: c.courseId?.toHexString() ?? null,
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** Links for citations: an assignment's page, or the Classroom post the passage came from. */
export async function messageViews(db: Db, list: MessageDoc[]): Promise<AssistantMessage[]> {
  const postIds = list.flatMap((m) =>
    m.segments.flatMap((s) =>
      s.citations.filter((c) => c.sourceType === "course_post").map((c) => c.sourceId),
    ),
  );
  const posts = postIds.length
    ? await db
        .collection<CoursePostDoc>("coursePosts")
        .find({ _id: { $in: postIds } }, { projection: { sourceUrl: 1 } })
        .toArray()
    : [];
  const postUrl = new Map(posts.map((p) => [p._id.toHexString(), p.sourceUrl]));
  const href = (c: StoredCitation): string | null => {
    if (c.sourceType === "course_post") return postUrl.get(c.sourceId.toHexString()) ?? null;
    return c.assignmentId ? `/app/assignments/${c.assignmentId.toHexString()}` : null;
  };
  return list.map((m) => ({
    id: m._id.toHexString(),
    role: m.role,
    text: m.text,
    status: m.status,
    segments: m.segments.map((s) => ({
      text: s.text,
      citations: s.citations.map((c): AssistantCitation => ({
        sourceType: c.sourceType,
        label: c.label,
        quote: c.quote,
        page: c.page,
        href: href(c),
      })),
    })),
    createdAt: m.createdAt.toISOString(),
  }));
}
