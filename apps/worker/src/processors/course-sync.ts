import {
  finishSyncRun,
  getGoogleAccountCredentials,
  markAccountStatus,
  recordAudit,
  startSyncRun,
  syncCourseListing,
  updateAccessToken,
} from "@acadely/database";
import { GoogleApiError, normalizeCourse, type ClassroomCourse } from "@acadely/google";
import type { CourseSyncJob } from "@acadely/queue";
import { decrypt, encrypt, type Keyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";

/** Refresh the access token if it expires within this margin. */
const REFRESH_MARGIN_MS = 2 * 60_000;

export interface CourseSyncDeps {
  db: Db;
  keyring: Keyring;
  refreshAccessToken: (
    refreshToken: string,
  ) => Promise<{ accessToken: string; expiresAt: Date | null; grantedScopes: string[] }>;
  listCourses: (accessToken: string) => Promise<ClassroomCourse[]>;
  now?: () => Date;
}

export type CourseSyncOutcome =
  | { status: "succeeded"; courses: number; created: number; updated: number; unavailable: number }
  | { status: "skipped"; reason: "no_account" | "not_active" }
  /** Needs the student (reconnect / grant access); retrying won't help. */
  | { status: "failed_permanent"; category: string }
  /** Temporary (network, rate limit, outage); the queue should retry. */
  | { status: "failed_retryable"; category: string };

/**
 * Syncs one student's Classroom course list. Deterministic code: no LLM involved.
 * Every run is recorded in syncRuns; the outcome tells the queue whether to retry.
 */
export async function runCourseSync(
  job: CourseSyncJob,
  deps: CourseSyncDeps,
): Promise<CourseSyncOutcome> {
  const now = deps.now ?? (() => new Date());
  const userId = new ObjectId(job.userId);
  const account = await getGoogleAccountCredentials(deps.db, userId);
  if (!account) return { status: "skipped", reason: "no_account" };
  if (account.connectionStatus === "revoked" || account.connectionStatus === "needs_reauth") {
    return { status: "skipped", reason: "not_active" };
  }

  const runId = await startSyncRun(
    deps.db,
    { userId, connectedAccountId: account._id, scope: "courses", trigger: job.trigger },
    now(),
  );

  const refresh = async (): Promise<string> => {
    if (!account.encryptedRefreshToken)
      throw new GoogleApiError("invalid_grant", "No refresh token stored");
    const fresh = await deps.refreshAccessToken(
      decrypt(account.encryptedRefreshToken, deps.keyring),
    );
    await updateAccessToken(
      deps.db,
      userId,
      account._id,
      encrypt(fresh.accessToken, deps.keyring),
      fresh.expiresAt,
      fresh.grantedScopes,
      now(),
    );
    return fresh.accessToken;
  };

  try {
    const stored = account.encryptedAccessToken;
    const fresh =
      stored !== null &&
      account.expiresAt !== null &&
      account.expiresAt.getTime() - now().getTime() >= REFRESH_MARGIN_MS;
    let accessToken = fresh && stored ? decrypt(stored, deps.keyring) : await refresh();

    let listing: ClassroomCourse[];
    try {
      listing = await deps.listCourses(accessToken);
    } catch (err) {
      // An access token can be revoked before its expiry; refresh once and retry.
      if (!(err instanceof GoogleApiError && err.category === "unauthenticated")) throw err;
      accessToken = await refresh();
      listing = await deps.listCourses(accessToken);
    }

    const counts = await syncCourseListing(
      deps.db,
      userId,
      account._id,
      listing.map(normalizeCourse),
      now(),
    );
    const summary = { courses: listing.length, ...counts };
    await finishSyncRun(deps.db, userId, runId, { status: "succeeded", counts: summary }, now());
    await recordAudit(
      deps.db,
      {
        userId,
        action: "sync.courses.completed",
        actor: "system",
        relatedEntityId: runId,
        metadata: summary,
      },
      now(),
    );
    return { status: "succeeded", ...summary };
  } catch (err) {
    if (!(err instanceof GoogleApiError)) {
      await finishSyncRun(
        deps.db,
        userId,
        runId,
        { status: "failed", errorCategory: "internal" },
        now(),
      );
      throw err;
    }
    await finishSyncRun(
      deps.db,
      userId,
      runId,
      { status: "failed", errorCategory: err.category },
      now(),
    );
    if (err.retryable) return { status: "failed_retryable", category: err.category };

    // Permanent: record why on the account so the UI can show the fix.
    const status =
      err.category === "invalid_grant" || err.category === "unauthenticated"
        ? "needs_reauth"
        : "error";
    await markAccountStatus(deps.db, userId, account._id, status, err.category, now());
    await recordAudit(
      deps.db,
      {
        userId,
        action: "sync.courses.failed",
        actor: "system",
        relatedEntityId: runId,
        metadata: { category: err.category },
      },
      now(),
    );
    return { status: "failed_permanent", category: err.category };
  }
}
