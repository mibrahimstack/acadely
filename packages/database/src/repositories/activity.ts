import { ObjectId, type Db } from "mongodb";
import type { AuditActor, AuditLogDoc, SyncCounts, SyncRunDoc } from "../types";

export async function recordAudit(
  db: Db,
  entry: {
    userId: ObjectId;
    action: string;
    actor: AuditActor;
    relatedEntityId?: ObjectId | null;
    metadata?: AuditLogDoc["metadata"];
  },
  now = new Date(),
): Promise<void> {
  await db.collection<AuditLogDoc>("auditLogs").insertOne({
    _id: new ObjectId(),
    userId: entry.userId,
    action: entry.action,
    actor: entry.actor,
    relatedEntityId: entry.relatedEntityId ?? null,
    timestamp: now,
    metadata: entry.metadata ?? {},
  });
}

export function listAudit(db: Db, userId: ObjectId, limit = 50): Promise<AuditLogDoc[]> {
  return db
    .collection<AuditLogDoc>("auditLogs")
    .find({ userId })
    .sort({ timestamp: -1, _id: -1 })
    .limit(limit)
    .toArray();
}

export async function startSyncRun(
  db: Db,
  run: Pick<SyncRunDoc, "userId" | "connectedAccountId" | "scope" | "trigger">,
  now = new Date(),
): Promise<ObjectId> {
  const _id = new ObjectId();
  await db.collection<SyncRunDoc>("syncRuns").insertOne({
    _id,
    ...run,
    provider: "google_classroom",
    status: "running",
    startedAt: now,
    finishedAt: null,
    counts: null,
    errorCategory: null,
  });
  return _id;
}

export async function finishSyncRun(
  db: Db,
  userId: ObjectId,
  runId: ObjectId,
  result:
    | {
        status: "succeeded" | "partial";
        counts: SyncCounts;
        courseErrors?: SyncRunDoc["courseErrors"];
      }
    | { status: "failed"; errorCategory: string; counts?: SyncCounts },
  now = new Date(),
): Promise<void> {
  await db.collection<SyncRunDoc>("syncRuns").updateOne(
    { _id: runId, userId },
    {
      $set: {
        status: result.status,
        finishedAt: now,
        counts: result.counts ?? null,
        errorCategory: result.status === "failed" ? result.errorCategory : null,
        courseErrors: result.status === "failed" ? [] : (result.courseErrors ?? []),
      },
    },
  );
}

export function latestSyncRun(db: Db, userId: ObjectId): Promise<SyncRunDoc | null> {
  return db
    .collection<SyncRunDoc>("syncRuns")
    .findOne({ userId }, { sort: { startedAt: -1, _id: -1 } });
}
