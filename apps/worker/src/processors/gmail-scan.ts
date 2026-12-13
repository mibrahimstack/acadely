import {
  AiEngineError,
  type EmailDeadlinesRequest,
  type EmailDeadlinesResult,
} from "@acadely/ai-client";
import {
  getGoogleAccountCredentials,
  getUser,
  processedMessageIds,
  recordEmailResult,
  recordGmailScan,
  updateAccessToken,
  type AssignmentDoc,
  type CourseDoc,
  type NewClaim,
} from "@acadely/database";
import {
  buildGmailQuery,
  gmailGranted,
  GoogleApiError,
  senderAddress,
  senderMatches,
  type GmailMessage,
} from "@acadely/google";
import type { GmailScanJob } from "@acadely/queue";
import { decrypt, encrypt, type Keyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import { calendarDateIn, isValidTimeZone } from "../notifications/zoned";
import { reconcileDeadlineConflicts } from "./deadline-conflicts";

const REFRESH_MARGIN_MS = 2 * 60_000;
/** Messages read per scan. Each may take a local-model call; the rest wait for the next scan. */
export const MAX_NEW_MESSAGES_PER_SCAN = 20;
/** Assignments offered to the model per email (open work, soonest deadline first). */
const MAX_CANDIDATES = 60;

export interface GmailScanDeps {
  db: Db;
  keyring: Keyring;
  refreshAccessToken: (
    refreshToken: string,
  ) => Promise<{ accessToken: string; expiresAt: Date | null; grantedScopes: string[] }>;
  listMessageIds: (
    accessToken: string,
    q: string,
  ) => Promise<{ ids: string[]; truncated: boolean }>;
  getMessage: (accessToken: string, id: string) => Promise<GmailMessage>;
  extract: (req: EmailDeadlinesRequest) => Promise<EmailDeadlinesResult>;
  now?: () => Date;
}

export type GmailScanOutcome =
  | { status: "succeeded"; counts: Record<string, number> }
  | { status: "skipped"; reason: "no_user" | "not_enabled" | "no_account" | "not_granted" }
  | {
      status: "failed_permanent" | "failed_retryable";
      category: string;
      /** Google's machine-readable reason (e.g. SERVICE_DISABLED) when it gave one; never content. */
      googleReason: string | null;
      counts: Record<string, number>;
    };

/**
 * Reads recent mail from the student's school domains, records which messages state a
 * deadline for one of their assignments (two verified quotes each), then reconciles those
 * claims with Classroom. Only message ids, senders, dates, the subject of messages with a
 * deadline, and the quotes are stored; bodies never are (docs/google-integration.md §2.4).
 */
export async function runGmailScan(
  job: GmailScanJob,
  deps: GmailScanDeps,
): Promise<GmailScanOutcome> {
  const now = deps.now ?? (() => new Date());
  const { db } = deps;
  const userId = new ObjectId(job.userId);
  const user = await getUser(db, userId);
  if (!user) return { status: "skipped", reason: "no_user" };
  const settings = user.gmail;
  if (!settings?.enabled || !settings.domains.length)
    return { status: "skipped", reason: "not_enabled" };

  const zone = user.timezone ?? user.detectedTimezone ?? null;
  const tz = zone && isValidTimeZone(zone) ? zone : null;
  const counts = {
    listed: 0,
    alreadyProcessed: 0,
    processed: 0,
    deferred: 0,
    senderMismatch: 0,
    noDate: 0,
    noDeadline: 0,
    withDeadline: 0,
    claims: 0,
    conflictsOpened: 0,
    agree: 0,
  };
  const finish = async (status: "succeeded" | "failed" | "skipped", errorCategory: string | null) =>
    recordGmailScan(db, userId, { at: now(), status, errorCategory, counts: { ...counts } });

  const account = await getGoogleAccountCredentials(db, userId);
  if (!account || account.connectionStatus !== "active") {
    await finish("skipped", "no_account");
    return { status: "skipped", reason: "no_account" };
  }
  if (!gmailGranted(account.grantedScopes)) {
    await finish("skipped", "not_granted");
    return { status: "skipped", reason: "not_granted" };
  }

  let accessToken = "";
  const refresh = async () => {
    if (!account.encryptedRefreshToken)
      throw new GoogleApiError("invalid_grant", "No refresh token stored");
    const fresh = await deps.refreshAccessToken(
      decrypt(account.encryptedRefreshToken, deps.keyring),
    );
    await updateAccessToken(
      db,
      userId,
      account._id,
      encrypt(fresh.accessToken, deps.keyring),
      fresh.expiresAt,
      fresh.grantedScopes,
      now(),
    );
    accessToken = fresh.accessToken;
    return accessToken;
  };
  const withToken = async <T>(call: (token: string) => Promise<T>): Promise<T> => {
    try {
      return await call(accessToken);
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.category === "unauthenticated")) throw err;
      return call(await refresh());
    }
  };

  try {
    const stored = account.encryptedAccessToken;
    const valid =
      stored !== null &&
      account.expiresAt !== null &&
      account.expiresAt.getTime() - now().getTime() >= REFRESH_MARGIN_MS;
    accessToken = valid && stored ? decrypt(stored, deps.keyring) : await refresh();

    const listing = await withToken((t) =>
      deps.listMessageIds(t, buildGmailQuery(settings.domains, settings.lookbackDays)),
    );
    counts.listed = listing.ids.length;
    const done = await processedMessageIds(db, userId, listing.ids);
    counts.alreadyProcessed = done.size;
    const pending = listing.ids.filter((id) => !done.has(id));
    const batch = pending.slice(0, MAX_NEW_MESSAGES_PER_SCAN);
    counts.deferred = pending.length - batch.length;

    const candidates = await candidateAssignments(db, userId, now());
    const candidateIds = new Set(candidates.map((c) => c.id));

    for (const id of batch) {
      const m = await withToken((t) => deps.getMessage(t, id));
      const base = {
        userId,
        provider: "gmail" as const,
        providerMessageId: m.id,
        threadId: m.threadId,
        receivedAt: m.receivedAt,
        senderAddress: senderAddress(m.from),
        processedAt: now(),
      };
      // Gmail search only narrows the listing; the sender's domain is checked here.
      if (!senderMatches(m.from, settings.domains)) {
        counts.senderMismatch += 1;
        await recordEmailResult(
          db,
          { ...base, subject: null, outcome: "sender_mismatch", model: null, promptVersion: null },
          [],
          now(),
        );
        continue;
      }
      const result = await deps.extract({
        subject: m.subject,
        plain: m.plain,
        html: m.html,
        received_on: tz
          ? calendarDateIn(m.receivedAt, tz)
          : m.receivedAt.toISOString().slice(0, 10),
        assignments: candidates,
      });
      const claims: NewClaim[] = result.claims
        .filter((c) => candidateIds.has(c.assignment_id))
        .map((c) => ({
          assignmentId: new ObjectId(c.assignment_id),
          assignmentQuote: c.assignment_quote,
          deadlineQuote: c.deadline_quote,
          date: c.date,
        }));
      const outcome = claims.length
        ? "deadline_found"
        : result.outcome === "no_date"
          ? "no_date"
          : "no_deadline";
      await recordEmailResult(
        db,
        {
          ...base,
          subject: claims.length ? m.subject : null,
          outcome,
          model: result.model,
          promptVersion: result.prompt_version,
        },
        claims,
        now(),
      );
      counts.processed += 1;
      counts.claims += claims.length;
      if (outcome === "deadline_found") counts.withDeadline += 1;
      else if (outcome === "no_date") counts.noDate += 1;
      else counts.noDeadline += 1;
    }

    const reconcile = await reconcileDeadlineConflicts(db, userId, tz, now());
    counts.conflictsOpened = reconcile.conflictsOpened;
    counts.agree = reconcile.agree;
    await finish("succeeded", null);
    return { status: "succeeded", counts };
  } catch (err) {
    const category =
      err instanceof GoogleApiError
        ? err.category
        : err instanceof AiEngineError
          ? err.category
          : null;
    if (category === null) {
      await finish("failed", "internal");
      throw err;
    }
    // Whatever was processed before the failure is kept; reconcile it anyway.
    await reconcileDeadlineConflicts(db, userId, tz, now()).catch(() => undefined);
    await finish("failed", category);
    const retryable =
      err instanceof GoogleApiError ? err.retryable : (err as AiEngineError).retryable;
    const googleReason = err instanceof GoogleApiError ? err.reason : null;
    return {
      status: retryable ? "failed_retryable" : "failed_permanent",
      category,
      googleReason,
      counts,
    };
  }
}

/** Open assignments still in Classroom, soonest deadline first, with their course names. */
async function candidateAssignments(
  db: Db,
  userId: ObjectId,
  now: Date,
): Promise<EmailDeadlinesRequest["assignments"]> {
  const open = await db
    .collection<AssignmentDoc>("assignments")
    .find(
      { userId, sourceStatus: "available", status: { $in: ["not_started", "in_progress"] } },
      { projection: { title: 1, courseId: 1, due: 1 } },
    )
    .toArray();
  const courses = await db
    .collection<CourseDoc>("courses")
    .find(
      { userId, _id: { $in: [...new Set(open.map((a) => a.courseId))] } },
      { projection: { name: 1 } },
    )
    .toArray();
  const names = new Map(courses.map((c) => [c._id.toHexString(), c.name]));
  // Current work first (deadline within the last 30 days or later, soonest first), then work
  // with no deadline, then older deadlines: an email is most likely about current work.
  const recent = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const when = (a: AssignmentDoc) => a.due?.instant ?? (a.due ? `${a.due.date}T23:59:59Z` : null);
  const rank = (a: AssignmentDoc) => {
    const w = when(a);
    return w === null ? 1 : w >= recent ? 0 : 2;
  };
  return open
    .sort((x, y) => rank(x) - rank(y) || (when(x) ?? "").localeCompare(when(y) ?? ""))
    .slice(0, MAX_CANDIDATES)
    .map((a) => ({
      id: a._id.toHexString(),
      title: a.title,
      course: names.get(a.courseId.toHexString()) ?? null,
    }));
}
