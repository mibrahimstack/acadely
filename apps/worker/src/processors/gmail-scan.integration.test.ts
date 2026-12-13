import {
  AiEngineError,
  type EmailDeadlinesRequest,
  type EmailDeadlinesResult,
} from "@acadely/ai-client";
import {
  closeMongo,
  deleteGmailData,
  effectiveDue,
  ensureDatabase,
  findOrCreateUserForGoogle,
  getAssignment,
  getDb,
  listAssignmentConflicts,
  listNotifications,
  resolveConflict,
  saveGmailSettings,
  syncCourseAssignments,
  updateUserSettings,
  upsertGoogleAccount,
  type AssignmentDoc,
  type IncomingAssignment,
  type StoredDue,
  type UserDoc,
} from "@acadely/database";
import { GMAIL_READONLY_SCOPE, GoogleApiError, type GmailMessage } from "@acadely/google";
import { encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runGmailScan, type GmailScanDeps } from "./gmail-scan";

/** Real MongoDB (MONGODB_INTEGRATION=1); Gmail and the AI engine are scripted fakes. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));
const NOW = new Date("2027-03-01T15:00:00Z");
const SIGN_IN = ["openid", "email", "profile"];

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

const dateOnly = (date: string): StoredDue => ({
  date,
  time: null,
  timezone: "UTC",
  instant: null,
  origin: "classroom_structured",
});

function item(id: string, title: string, due: StoredDue | null): IncomingAssignment {
  return {
    providerAssignmentId: id,
    title,
    description: null,
    due,
    sourceUrl: null,
    providerCreatedAt: "2027-02-01T00:00:00Z",
    providerUpdatedAt: "2027-02-01T00:00:00Z",
    workType: "ASSIGNMENT",
    maxPoints: null,
    state: "PUBLISHED",
    materials: [],
    raw: { id, due },
  };
}

function mail(id: string, from: string, subject: string, plain: string): GmailMessage {
  return {
    id,
    threadId: `t-${id}`,
    receivedAt: new Date("2027-02-27T10:00:00Z"),
    from,
    subject,
    plain,
    html: null,
  };
}

/** The scripted engine: a claim when the subject names a known title and a date. */
function scriptedEngine(
  script: Record<string, { title: string; date: string; quote: string } | null>,
) {
  const calls: EmailDeadlinesRequest[] = [];
  const extract = (req: EmailDeadlinesRequest): Promise<EmailDeadlinesResult> => {
    calls.push(req);
    const s = script[req.subject];
    const target = s ? req.assignments.find((a) => a.title === s.title) : undefined;
    return Promise.resolve({
      outcome: s && target ? "deadline_found" : "no_deadline",
      claims:
        s && target
          ? [
              {
                assignment_id: target.id,
                assignment_quote: s.title,
                deadline_quote: s.quote,
                date: s.date,
              },
            ]
          : [],
      proposed_count: s ? 1 : 0,
      rejected: {},
      injection_flagged: false,
      truncated: false,
      model: "scripted",
      prompt_version: "email-v1",
      duration_ms: 1,
    });
  };
  return { calls, extract };
}

describe.skipIf(!enabled)("gmail scan and deadline conflicts (real MongoDB)", () => {
  let db: Db;
  let seq = 0;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_gmail_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function student(opts: {
    scopes?: string[];
    gmail?: boolean;
    listing: IncomingAssignment[];
  }) {
    seq += 1;
    const { user } = await findOrCreateUserForGoogle(db, {
      sub: `g-${seq}`,
      email: `g${seq}@uni.edu`,
      name: null,
      picture: null,
    });
    await updateUserSettings(db, user._id, { timezone: "America/New_York" });
    const accountId = await upsertGoogleAccount(db, {
      userId: user._id,
      sub: `g-${seq}`,
      email: `g${seq}@uni.edu`,
      hostedDomain: "uni.edu",
      accessToken: encrypt("access", keyring),
      refreshToken: encrypt("refresh", keyring),
      expiresAt: new Date(NOW.getTime() + 3600_000),
      grantedScopes: opts.scopes ?? [...SIGN_IN, GMAIL_READONLY_SCOPE],
    });
    if (opts.gmail ?? true)
      await saveGmailSettings(db, user._id, { enabled: true, domains: ["uni.edu"] }, NOW);
    const ctx = {
      userId: user._id,
      connectedAccountId: accountId,
      courseId: new ObjectId(),
      providerCourseId: `c-${seq}`,
    };
    const sync = (listing: IncomingAssignment[], now = NOW) =>
      syncCourseAssignments(db, { ...ctx, listing, submissions: [] }, now);
    await sync(opts.listing);
    const byTitle = async (title: string) =>
      (await db
        .collection<AssignmentDoc>("assignments")
        .findOne({ userId: user._id, title })) as AssignmentDoc;
    return { userId: user._id, sync, byTitle };
  }

  function deps(
    messages: GmailMessage[],
    extract: GmailScanDeps["extract"],
  ): GmailScanDeps & { listed: string[] } {
    const listed: string[] = [];
    return {
      db,
      keyring,
      listed,
      refreshAccessToken: () =>
        Promise.resolve({ accessToken: "new", expiresAt: null, grantedScopes: [] }),
      listMessageIds: (_t, q) => {
        listed.push(q);
        return Promise.resolve({ ids: messages.map((m) => m.id), truncated: false });
      },
      getMessage: (_t, id) => {
        const m = messages.find((x) => x.id === id);
        return m ? Promise.resolve(m) : Promise.reject(new Error("unknown id"));
      },
      extract,
      now: () => NOW,
    };
  }

  const inbox = [
    mail("m1", "Prof. Lee <lee@uni.edu>", "Essay 2 moved", "Essay 2 is now due on March 8."),
    mail("m2", "Attacker <x@uni.edu.evil.com>", "Essay 2 cancelled", "Essay 2 is due on April 30."),
    mail("m3", "Registrar <office@mail.uni.edu>", "Library hours", "The library closes early."),
  ];
  const script = {
    "Essay 2 moved": { title: "Essay 2", date: "2027-03-08", quote: "now due on March 8" },
    "Essay 2 cancelled": { title: "Essay 2", date: "2027-04-30", quote: "due on April 30" },
  };

  it("opens one conflict that the student must resolve, and notifies once", async () => {
    const s = await student({
      listing: [item("A", "Essay 2", dateOnly("2027-03-05")), item("B", "Quiz 1", null)],
    });
    const engine = scriptedEngine(script);
    const d = deps(inbox, engine.extract);

    const first = await runGmailScan({ userId: s.userId.toHexString() }, d);
    expect(first.status).toBe("succeeded");
    expect(d.listed).toEqual(["newer_than:30d -from:me from:uni.edu"]);
    // The spoofed sender never reaches the model; the subdomain sender does.
    expect(engine.calls.map((c) => c.subject)).toEqual(["Essay 2 moved", "Library hours"]);
    if (first.status !== "succeeded") return;
    expect(first.counts).toMatchObject({
      processed: 2,
      senderMismatch: 1,
      withDeadline: 1,
      claims: 1,
      conflictsOpened: 1,
    });

    const a = await s.byTitle("Essay 2");
    const conflicts = await listAssignmentConflicts(db, s.userId, a._id);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      status: "open",
      emailDate: "2027-03-08",
      classroomDueKey: "date-2027-03-05",
    });
    const notes = await listNotifications(db, s.userId);
    expect(notes.filter((n) => n.type === "review_required").map((n) => n.title)).toEqual([
      "Deadline conflict: Essay 2",
    ]);
    // Nothing changes until the student decides.
    expect(effectiveDue(a)?.date).toBe("2027-03-05");

    // Scanning again reads nothing new and adds nothing.
    const again = await runGmailScan({ userId: s.userId.toHexString() }, d);
    expect(again.status === "succeeded" && again.counts.alreadyProcessed).toBe(3);
    expect(engine.calls).toHaveLength(2);
    expect(await listAssignmentConflicts(db, s.userId, a._id)).toHaveLength(1);
    expect(
      (await listNotifications(db, s.userId)).filter((n) => n.type === "review_required"),
    ).toHaveLength(1);
    // Stored: no bodies; the subject only where a deadline was found.
    const stored = await db.collection("emailMessages").find({ userId: s.userId }).toArray();
    expect(stored.map((m) => [m.providerMessageId, m.outcome, m.subject]).sort()).toEqual([
      ["m1", "deadline_found", "Essay 2 moved"],
      ["m2", "sender_mismatch", null],
      ["m3", "no_deadline", null],
    ]);
    expect(JSON.stringify(stored)).not.toContain("library closes");
  });

  it("choosing the email's date changes the working deadline until Classroom changes", async () => {
    const s = await student({ listing: [item("A", "Essay 2", dateOnly("2027-03-05"))] });
    await runGmailScan(
      { userId: s.userId.toHexString() },
      deps(inbox, scriptedEngine(script).extract),
    );
    const a = await s.byTitle("Essay 2");
    const [conflict] = await listAssignmentConflicts(db, s.userId, a._id);
    if (!conflict) throw new Error("expected a conflict");

    expect(await resolveConflict(db, s.userId, conflict._id, "email", NOW)).toMatchObject({
      ok: true,
    });
    const chosen = await getAssignment(db, s.userId, a._id);
    expect(effectiveDue(must(chosen))).toMatchObject({
      date: "2027-03-08",
      origin: "student_provided",
    });
    // A second decision is refused.
    expect(await resolveConflict(db, s.userId, conflict._id, "classroom", NOW)).toEqual({
      ok: false,
      reason: "not_open",
    });

    // The teacher now sets Classroom to the email's date: they agree, no new conflict.
    await s.sync([item("A", "Essay 2", dateOnly("2027-03-08"))], new Date(NOW.getTime() + 60_000));
    const after = await getAssignment(db, s.userId, a._id);
    expect(effectiveDue(must(after))).toMatchObject({
      date: "2027-03-08",
      origin: "classroom_structured",
    });
    await runGmailScan(
      { userId: s.userId.toHexString() },
      deps(inbox, scriptedEngine(script).extract),
    );
    expect((await listAssignmentConflicts(db, s.userId, a._id)).map((c) => c.status)).toEqual([
      "resolved",
    ]);
  });

  it("a Classroom change while a conflict is open supersedes it and asks again", async () => {
    const s = await student({ listing: [item("A", "Essay 2", dateOnly("2027-03-05"))] });
    const d = deps(inbox, scriptedEngine(script).extract);
    await runGmailScan({ userId: s.userId.toHexString() }, d);
    const a = await s.byTitle("Essay 2");
    const [old] = await listAssignmentConflicts(db, s.userId, a._id);

    await s.sync([item("A", "Essay 2", dateOnly("2027-03-06"))], new Date(NOW.getTime() + 60_000));
    // Deciding on dates that are no longer shown is refused.
    expect(await resolveConflict(db, s.userId, must(old)._id, "email", NOW)).toEqual({
      ok: false,
      reason: "stale",
    });
    await runGmailScan({ userId: s.userId.toHexString() }, d);
    const list = await listAssignmentConflicts(db, s.userId, a._id);
    expect(list.map((c) => [c.status, c.classroomDueKey])).toEqual([
      ["open", "date-2027-03-06"],
      ["superseded", "date-2027-03-05"],
    ]);
  });

  it("an email deadline for work with no Classroom due date is a conflict too", async () => {
    const s = await student({ listing: [item("A", "Essay 2", null)] });
    await runGmailScan(
      { userId: s.userId.toHexString() },
      deps(inbox, scriptedEngine(script).extract),
    );
    const a = await s.byTitle("Essay 2");
    expect(
      (await listAssignmentConflicts(db, s.userId, a._id)).map((c) => c.classroomDueKey),
    ).toEqual(["none"]);
  });

  it("skips students who haven't turned Gmail on or granted access", async () => {
    const off = await student({ gmail: false, listing: [] });
    const noScope = await student({ scopes: SIGN_IN, listing: [] });
    const engine = scriptedEngine(script);
    expect(
      await runGmailScan({ userId: off.userId.toHexString() }, deps(inbox, engine.extract)),
    ).toEqual({
      status: "skipped",
      reason: "not_enabled",
    });
    expect(
      await runGmailScan({ userId: noScope.userId.toHexString() }, deps(inbox, engine.extract)),
    ).toEqual({
      status: "skipped",
      reason: "not_granted",
    });
    expect(engine.calls).toHaveLength(0);
  });

  it("an engine outage stores nothing for the unread mail, so the next scan retries it", async () => {
    const s = await student({ listing: [item("A", "Essay 2", dateOnly("2027-03-05"))] });
    const down = () => Promise.reject(new AiEngineError("llm_unavailable", true, "down"));
    const failed = await runGmailScan({ userId: s.userId.toHexString() }, deps(inbox, down));
    expect(failed).toMatchObject({
      status: "failed_retryable",
      category: "llm_unavailable",
      googleReason: null,
    });
    const engine = scriptedEngine(script);
    const ok = await runGmailScan({ userId: s.userId.toHexString() }, deps(inbox, engine.extract));
    expect(ok.status).toBe("succeeded");
    expect(engine.calls.map((c) => c.subject)).toEqual(["Essay 2 moved", "Library hours"]);
  });

  it("a disabled Gmail API fails permanently and reports Google's reason, not content", async () => {
    const s = await student({ listing: [item("A", "Essay 2", dateOnly("2027-03-05"))] });
    const engine = scriptedEngine(script);
    const d = deps(inbox, engine.extract);
    d.listMessageIds = () =>
      Promise.reject(
        new GoogleApiError("permission_denied", "Gmail API disabled", 403, "SERVICE_DISABLED"),
      );
    const failed = await runGmailScan({ userId: s.userId.toHexString() }, d);
    expect(failed).toMatchObject({
      status: "failed_permanent",
      category: "permission_denied",
      googleReason: "SERVICE_DISABLED",
    });
    expect(engine.calls).toHaveLength(0);
    const user = await db.collection<UserDoc>("users").findOne({ _id: s.userId });
    expect(user?.gmail?.lastScan).toMatchObject({
      status: "failed",
      errorCategory: "permission_denied",
    });
  });

  it("deleting email data removes claims, conflicts and chosen deadlines only", async () => {
    const s = await student({ listing: [item("A", "Essay 2", dateOnly("2027-03-05"))] });
    await runGmailScan(
      { userId: s.userId.toHexString() },
      deps(inbox, scriptedEngine(script).extract),
    );
    const a = await s.byTitle("Essay 2");
    const [c] = await listAssignmentConflicts(db, s.userId, a._id);
    await resolveConflict(db, s.userId, must(c)._id, "email", NOW);

    const deleted = await deleteGmailData(db, s.userId, NOW);
    expect(deleted).toEqual({
      emailMessages: 3,
      deadlineClaims: 1,
      conflicts: 1,
      chosenDeadlines: 1,
    });
    const after = await getAssignment(db, s.userId, a._id);
    expect(effectiveDue(must(after))?.date).toBe("2027-03-05");
    expect(after?.title).toBe("Essay 2");
    const user = await db.collection("users").findOne({ _id: s.userId });
    expect(user?.gmail).toMatchObject({ enabled: false, lastScan: null });
  });
});
