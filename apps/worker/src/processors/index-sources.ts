import type { IndexInfo, IndexSourceRequest, IndexSourceResult } from "@acadely/ai-client";
import {
  deleteSourceChunks,
  listIndexedSources,
  replaceSourceChunks,
  type AssignmentDoc,
  type ChunkSourceType,
  type CoursePostDoc,
  type DocumentDoc,
} from "@acadely/database";
import type { IndexJob } from "@acadely/queue";
import { contentHash } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";

export interface IndexDeps {
  db: Db;
  info: () => Promise<IndexInfo>;
  index: (req: IndexSourceRequest) => Promise<IndexSourceResult>;
  remove: (userId: string, sourceId: string) => Promise<void>;
}

export type IndexOutcome =
  | { status: "not_configured" }
  | {
      status: "done";
      embeddingModel: string;
      indexed: number;
      unchanged: number;
      removed: number;
      chunks: number;
    };

/** One searchable source, built only from text Acadely already stores. */
interface Source {
  sourceType: ChunkSourceType;
  sourceId: ObjectId;
  courseId: ObjectId | null;
  assignmentId: ObjectId | null;
  label: string;
  text: string;
  pages: { page: number; char_start: number; char_end: number }[];
}

function joinTitle(title: string | null, body: string | null): string {
  return [title?.trim(), body?.trim()].filter(Boolean).join("\n\n");
}

function postLabel(p: CoursePostDoc): string {
  if (p.kind === "material") return `Material: ${p.title ?? "untitled"}`;
  const day = p.providerCreatedAt?.slice(0, 10);
  return day ? `Announcement, ${day}` : "Announcement";
}

async function currentSources(db: Db, userId: ObjectId): Promise<Source[]> {
  const [assignments, posts, documents] = await Promise.all([
    db
      .collection<AssignmentDoc>("assignments")
      .find({ userId, sourceStatus: "available" })
      .project<Pick<AssignmentDoc, "_id" | "courseId" | "title" | "originalDescription">>({
        title: 1,
        courseId: 1,
        originalDescription: 1,
      })
      .toArray(),
    db
      .collection<CoursePostDoc>("coursePosts")
      .find({ userId, sourceStatus: "available" })
      .toArray(),
    db
      .collection<DocumentDoc>("documents")
      .find({ userId, processingStatus: "processed" })
      .toArray(),
  ]);
  const sources: Source[] = [
    ...assignments.map((a) => ({
      sourceType: "assignment" as const,
      sourceId: a._id,
      courseId: a.courseId,
      assignmentId: a._id,
      label: a.title,
      text: joinTitle(a.title, a.originalDescription),
      pages: [],
    })),
    // A material with no description is only a title (its files aren't readable without
    // Drive access), so it isn't worth a passage on its own.
    ...posts
      .filter((p) => p.text?.trim())
      .map((p) => ({
        sourceType: "course_post" as const,
        sourceId: p._id,
        courseId: p.courseId,
        assignmentId: null,
        label: postLabel(p),
        text: p.kind === "material" ? joinTitle(p.title, p.text) : (p.text ?? ""),
        pages: [],
      })),
    ...documents
      .filter((d) => d.extractedText.trim())
      .map((d) => ({
        sourceType: "document" as const,
        sourceId: d._id,
        courseId: d.courseId,
        assignmentId: d.assignmentId,
        label: d.fileName,
        text: d.extractedText,
        pages: d.pages.map((p) => ({ page: p.page, char_start: p.charStart, char_end: p.charEnd })),
      })),
  ];
  return sources.filter((s) => s.text.length > 0);
}

/**
 * Brings the user's passages in line with their stored sources: new or changed sources (or
 * ones built with a different embedding model) are indexed, unchanged ones skipped, and
 * sources that are gone (deleted upload, removed post) lose their passages. Safe to repeat.
 */
export async function runIndexSources(job: IndexJob, deps: IndexDeps): Promise<IndexOutcome> {
  const { embedding_model: model } = await deps.info();
  if (!model) return { status: "not_configured" };
  const userId = new ObjectId(job.userId);
  const sources = await currentSources(deps.db, userId);
  const indexed = new Map(
    (await listIndexedSources(deps.db, userId)).map((s) => [`${s.sourceType}:${s.sourceId}`, s]),
  );
  const counts = { indexed: 0, unchanged: 0, removed: 0, chunks: 0 };

  for (const s of sources) {
    const key = `${s.sourceType}:${s.sourceId}`;
    const hash = contentHash({ label: s.label, text: s.text, pages: s.pages });
    const existing = indexed.get(key);
    indexed.delete(key);
    if (existing?.sourceHash === hash && existing.embeddingModel === model) {
      counts.unchanged += 1;
      continue;
    }
    const result = await deps.index({
      user_id: job.userId,
      source_type: s.sourceType,
      source_id: s.sourceId.toHexString(),
      course_id: s.courseId?.toHexString() ?? null,
      assignment_id: s.assignmentId?.toHexString() ?? null,
      label: s.label,
      text: s.text,
      pages: s.pages,
    });
    await replaceSourceChunks(deps.db, {
      userId,
      courseId: s.courseId,
      assignmentId: s.assignmentId,
      sourceType: s.sourceType,
      sourceId: s.sourceId,
      sourceHash: hash,
      label: s.label,
      embeddingModel: result.embedding_model,
      chunks: result.chunks.map((c) => ({
        index: c.index,
        text: c.text,
        charStart: c.char_start,
        charEnd: c.char_end,
        page: c.page,
      })),
    });
    counts.indexed += 1;
    counts.chunks += result.chunks.length;
  }

  // Whatever is left was indexed before but no longer exists (or has no text).
  for (const gone of indexed.values()) {
    await deps.remove(job.userId, gone.sourceId.toHexString());
    await deleteSourceChunks(deps.db, userId, gone.sourceType, gone.sourceId);
    counts.removed += 1;
  }
  return { status: "done", embeddingModel: model, ...counts };
}
