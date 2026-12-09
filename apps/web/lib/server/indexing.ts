import "server-only";
import { indexJobId, indexJobNames, indexJobOptions } from "@acadely/queue";
import type { ObjectId } from "mongodb";
import { documentsQueue } from "./redis";

/**
 * Queues re-indexing of the student's passages for the assistant (after an upload or a
 * deletion). Best effort: if Redis is down the upload still succeeds, and the next sync
 * queues indexing again, which also removes passages of deleted files.
 */
export async function requestIndexing(userId: ObjectId): Promise<boolean> {
  try {
    await documentsQueue().add(
      indexJobNames.reconcile,
      { userId: userId.toHexString() },
      { ...indexJobOptions, jobId: indexJobId(userId.toHexString()) },
    );
    return true;
  } catch {
    return false;
  }
}
