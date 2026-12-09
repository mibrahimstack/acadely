import { ObjectId, type Db } from "mongodb";

import type { ChunkSourceType, SourceChunkDoc } from "../types";

const chunks = (db: Db) => db.collection<SourceChunkDoc>("documentChunks");

export interface IndexedSource {
  sourceType: ChunkSourceType;
  sourceId: ObjectId;
  sourceHash: string;
  embeddingModel: string;
}

/** One entry per source that has passages stored, with the hash and model they were built from. */
export async function listIndexedSources(db: Db, userId: ObjectId): Promise<IndexedSource[]> {
  const rows = await chunks(db)
    .aggregate<{
      _id: { sourceType: ChunkSourceType; sourceId: ObjectId };
      sourceHash: string;
      embeddingModel: string;
    }>([
      { $match: { userId } },
      {
        $group: {
          _id: { sourceType: "$sourceType", sourceId: "$sourceId" },
          sourceHash: { $first: "$sourceHash" },
          embeddingModel: { $first: "$embeddingModel" },
        },
      },
    ])
    .toArray();
  return rows.map((r) => ({
    ...r._id,
    sourceHash: r.sourceHash,
    embeddingModel: r.embeddingModel,
  }));
}

export interface SourceChunkInput {
  userId: ObjectId;
  courseId: ObjectId | null;
  assignmentId: ObjectId | null;
  sourceType: ChunkSourceType;
  sourceId: ObjectId;
  sourceHash: string;
  label: string;
  embeddingModel: string;
  chunks: {
    index: number;
    text: string;
    charStart: number;
    charEnd: number;
    page: number | null;
  }[];
}

/** Replaces a source's stored passages with the ones just indexed. */
export async function replaceSourceChunks(
  db: Db,
  input: SourceChunkInput,
  now = new Date(),
): Promise<void> {
  await deleteSourceChunks(db, input.userId, input.sourceType, input.sourceId);
  if (input.chunks.length === 0) return;
  const { chunks: list, ...source } = input;
  await chunks(db).insertMany(
    list.map((c): SourceChunkDoc => ({
      _id: new ObjectId(),
      ...source,
      chunkIndex: c.index,
      text: c.text,
      charStart: c.charStart,
      charEnd: c.charEnd,
      page: c.page,
      createdAt: now,
    })),
  );
}

export async function deleteSourceChunks(
  db: Db,
  userId: ObjectId,
  sourceType: ChunkSourceType,
  sourceId: ObjectId,
): Promise<number> {
  const res = await chunks(db).deleteMany({ userId, sourceType, sourceId });
  return res.deletedCount;
}

/** The stored passage a citation points to, if it still exists and belongs to the user. */
export function getSourceChunk(
  db: Db,
  userId: ObjectId,
  sourceType: ChunkSourceType,
  sourceId: ObjectId,
  chunkIndex: number,
) {
  return chunks(db).findOne({ userId, sourceType, sourceId, chunkIndex });
}

export async function hasIndexedSources(db: Db, userId: ObjectId): Promise<boolean> {
  return (await chunks(db).countDocuments({ userId }, { limit: 1 })) > 0;
}
