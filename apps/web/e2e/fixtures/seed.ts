import {
  closeMongo,
  completeAnalysisRun,
  completeExecution,
  addMessage,
  createAnalysisRun,
  createConversation,
  createNotification,
  createPlanExecution,
  createSession,
  deleteUserData,
  findOrCreateUserForGoogle,
  getAssignmentAnalysis,
  getAssignmentPlan,
  getDb,
  interruptExecution,
  listAssignments,
  listCourses,
  listVerifiedRequirements,
  openConflict,
  recordEmailResult,
  saveGmailSettings,
  setTaskStatus,
  syncCourseAssignments,
  syncCourseListing,
  upsertGoogleAccount,
  type IncomingAssignment,
} from "@acadely/database";
import { encrypt, generateKeyEntry, parseKeyring, randomToken } from "@acadely/security";
import type { BrowserContext } from "@playwright/test";
import type { ObjectId } from "mongodb";

/**
 * TEST FIXTURE ONLY. Creates a student and a session directly in MongoDB so E2E tests can
 * exercise the signed-in app without a real Google sign-in (which can't be automated).
 * Placeholder tokens are encrypted with a throwaway key and never sent anywhere.
 */
const db = () =>
  getDb(
    process.env.MONGODB_URI ?? "mongodb://localhost:27017",
    process.env.MONGODB_DB ?? "acadely",
  );
const throwawayKeyring = parseKeyring(generateKeyEntry("e2e"));

export interface SeededStudent {
  userId: ObjectId;
  email: string;
  name: string;
}

export async function seedStudent(
  context: BrowserContext,
  opts: {
    connected?: boolean;
    courses?: string[];
    assignments?: boolean;
    analysis?: boolean;
    /** A stored plan for the analyzed assignment; "approval": plus a run awaiting approval. */
    plan?: "stored" | "approval";
    /** "Seeded problem set" has no description: its instructions are only in a Drive file. */
    fileOnly?: boolean;
    /** A stored assistant conversation: one cited answer and one refusal (no engine call). */
    conversation?: boolean;
    /** Two unread notifications as the worker would store them: a reminder and a summary. */
    notifications?: boolean;
    /** Gmail access granted and checks on (Phase 9). */
    gmail?: boolean;
    /** An email claim for "Seeded problem set" that disagrees with Classroom (needs gmail). */
    conflict?: boolean;
  } = {},
): Promise<SeededStudent> {
  const d = await db();
  const id = randomToken(6);
  const email = `e2e-${id}@example.com`;
  const name = `E2E Student ${id}`;
  const { user } = await findOrCreateUserForGoogle(d, {
    sub: `e2e-${id}`,
    email,
    name,
    picture: null,
  });
  if (opts.connected) {
    const accountId = await upsertGoogleAccount(d, {
      userId: user._id,
      sub: `e2e-${id}`,
      email,
      hostedDomain: null,
      accessToken: encrypt("placeholder-access", throwawayKeyring),
      refreshToken: encrypt("placeholder-refresh", throwawayKeyring),
      expiresAt: new Date(Date.now() + 3600_000),
      grantedScopes: [
        "https://www.googleapis.com/auth/classroom.courses.readonly",
        "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
        ...(opts.gmail ? ["https://www.googleapis.com/auth/gmail.readonly"] : []),
      ],
    });
    if (opts.gmail)
      await saveGmailSettings(d, user._id, { enabled: true, domains: ["example.edu"] });
    if (opts.courses?.length) {
      await syncCourseListing(
        d,
        user._id,
        accountId,
        opts.courses.map((n, i) => ({
          providerCourseId: `${id}-${i}`,
          name: n,
          section: null,
          description: null,
          room: null,
          courseState: "ACTIVE",
          sourceUrl: null,
          providerUpdatedAt: null,
          raw: {},
        })),
      );
      if (opts.assignments) await seedAssignments(d, user._id, accountId, opts.fileOnly);
      if (opts.assignments && opts.analysis) await seedAnalysis(d, user._id);
      if (opts.assignments && opts.analysis && opts.plan) await seedPlan(d, user._id, opts.plan);
      if (opts.assignments && opts.conversation) await seedConversation(d, user._id);
      if (opts.assignments && opts.conflict) await seedConflict(d, user._id);
    }
  }
  if (opts.notifications) await seedNotifications(d, user._id);
  const { token, expiresAt } = await createSession(d, user._id, "playwright");
  const base = {
    domain: "localhost",
    path: "/",
    expires: Math.floor(expiresAt.getTime() / 1000),
    sameSite: "Lax" as const,
  };
  await context.addCookies([
    { ...base, name: "acadely_session", value: token, httpOnly: true },
    { ...base, name: "acadely_csrf", value: randomToken(), httpOnly: false },
  ]);
  return { userId: user._id, email, name };
}

async function seedNotifications(d: Awaited<ReturnType<typeof db>>, userId: ObjectId) {
  const [first] = await listAssignments(d, userId);
  await createNotification(
    d,
    {
      userId,
      type: "daily_summary",
      title: "Today's deadlines",
      message: "1 due tomorrow.",
      relatedEntityId: null,
      idempotencyKey: "daily_summary:e2e",
    },
    new Date(Date.now() - 2 * 3600_000),
  );
  await createNotification(d, {
    userId,
    type: "deadline_reminder",
    title: `Reminder: ${first?.title ?? "Seeded assignment"}`,
    message: "Due tomorrow (seeded).",
    relatedEntityId: first?._id ?? null,
    idempotencyKey: "deadline_reminder:e2e",
  });
}

/**
 * As the worker stores it after verifying both quotes: an email says the problem set is due
 * Jan 25, 2030; Classroom says Jan 20, 2030 at 17:00 UTC.
 */
async function seedConflict(d: Awaited<ReturnType<typeof db>>, userId: ObjectId) {
  const a = (await listAssignments(d, userId)).find((x) => x.title === "Seeded problem set");
  if (!a) throw new Error("seed: no problem set");
  const providerMessageId = `e2e-msg-${randomToken(4)}`;
  await recordEmailResult(
    d,
    {
      userId,
      provider: "gmail",
      providerMessageId,
      threadId: providerMessageId,
      receivedAt: new Date("2030-01-05T09:00:00Z"),
      senderAddress: "teacher@example.edu",
      subject: "Problem set extension",
      outcome: "deadline_found",
      model: "e2e-fixture-model",
      promptVersion: "email-v1",
      processedAt: new Date(),
    },
    [
      {
        assignmentId: a._id,
        assignmentQuote: "Seeded problem set",
        deadlineQuote: "now due on January 25",
        date: "2030-01-25",
      },
    ],
  );
  const claim = await d.collection("deadlineClaims").findOne({ userId, providerMessageId });
  if (!claim) throw new Error("seed: claim not stored");
  await openConflict(d, {
    userId,
    assignmentId: a._id,
    claimId: claim._id,
    classroomDue: a.due,
    emailDate: "2030-01-25",
  });
}

export async function removeStudent(s: SeededStudent) {
  await deleteUserData(await db(), s.userId);
}

export async function closeSeedConnection() {
  await closeMongo();
}

/**
 * Two assignments in the first seeded course, synced twice: the second sync moves one deadline,
 * so the app shows a real version 2 and a "Due date changed" entry in the change history.
 */
async function seedAssignments(
  d: Awaited<ReturnType<typeof db>>,
  userId: ObjectId,
  accountId: ObjectId,
  fileOnly = false,
) {
  const [course] = await listCourses(d, userId);
  if (!course) throw new Error("seed: no course");
  const due = (day: number) => ({
    date: `2030-01-${String(day).padStart(2, "0")}`,
    time: "17:00:00",
    timezone: "UTC",
    instant: `2030-01-${String(day).padStart(2, "0")}T17:00:00Z`,
    origin: "classroom_structured" as const,
  });
  const item = (id: string, title: string, day: number): IncomingAssignment => ({
    providerAssignmentId: id,
    title,
    description: fileOnly && id === "e2e-a2" ? null : `Seeded instructions for ${title}.`,
    due: due(day),
    sourceUrl: null,
    providerCreatedAt: null,
    providerUpdatedAt: null,
    workType: "ASSIGNMENT",
    maxPoints: 20,
    state: "PUBLISHED",
    materials: [{ kind: "drive", id: "e2eSpecFile1", title: "spec.pdf", url: null }],
    raw: { id, title },
  });
  const base = {
    userId,
    connectedAccountId: accountId,
    courseId: course._id,
    providerCourseId: course.providerCourseId,
    submissions: [],
  };
  await syncCourseAssignments(d, {
    ...base,
    listing: [item("e2e-a1", "Seeded lab report", 10), item("e2e-a2", "Seeded problem set", 20)],
  });
  await syncCourseAssignments(d, {
    ...base,
    listing: [item("e2e-a1", "Seeded lab report", 12), item("e2e-a2", "Seeded problem set", 20)],
  });
}

/**
 * A stored analysis of "Seeded lab report", written through the same repository the worker
 * uses. The evidence quotes the seeded description at its real offsets.
 */
async function seedAnalysis(d: Awaited<ReturnType<typeof db>>, userId: ObjectId) {
  const a = (await listAssignments(d, userId)).find((x) => x.title === "Seeded lab report");
  if (!a?.originalDescription) throw new Error("seed: no lab report");
  const quote = "Seeded instructions";
  const start = a.originalDescription.indexOf(quote);
  const { run } = await createAnalysisRun(d, { assignment: a, trigger: "student" });
  await completeAnalysisRun(
    d,
    run,
    {
      outcome: "analyzed",
      model: "e2e-fixture-model",
      promptVersion: "extract-v1",
      durationMs: 1,
      proposedCount: 2,
      rejectedCount: 1,
      requirements: [
        {
          text: "Follow the seeded instructions",
          type: "deliverable",
          verification: "verified",
          evidence: {
            sourceId: "description",
            quote,
            charStart: start,
            charEnd: start + quote.length,
            page: null,
          },
          rejectionReason: null,
        },
        {
          text: "Write it in Java",
          type: "language",
          verification: "rejected",
          evidence: null,
          rejectionReason: "Quote not found in any source.",
        },
      ],
      deadlineMentions: [],
      ambiguities: [],
      missingFields: [
        {
          field: "gradingCriteria",
          label: "Grading criteria",
          explanation: "No rubric or grading criteria were found in the provided sources.",
        },
      ],
      validation: [
        {
          name: "Evidence",
          status: "warning",
          detail: "1 of 2 proposed requirements had no matching quote and was dropped.",
        },
      ],
      injectionFindings: [],
    },
    [
      {
        sourceId: "description",
        sourceType: "coursework_description",
        label: "Classroom description",
        contentHash: "e2e",
        chars: a.originalDescription.length,
        sourceUrl: null,
      },
    ],
    ["spec.pdf"],
  );
  if (!(await getAssignmentAnalysis(d, userId, a._id)).completed) throw new Error("seed: analysis");
}

const fixtureReport = (summary: string) => ({
  steps: [
    { node: "propose", summary: "The model proposed 2 tasks.", ms: 1 },
    { node: "validate", summary, ms: 0 },
  ],
  notes: [],
  model: "e2e-fixture-model",
  promptVersion: "plan-v1",
});

/**
 * A stored plan for "Seeded lab report", written through the repository the worker uses:
 * one required task citing the verified requirement and one optional suggestion after it.
 * With "approval", the first task is done and a second run is paused for the student's
 * decision, as the worker records it when the engine interrupts.
 */
async function seedPlan(
  d: Awaited<ReturnType<typeof db>>,
  userId: ObjectId,
  mode: "stored" | "approval",
) {
  const a = (await listAssignments(d, userId)).find((x) => x.title === "Seeded lab report");
  const { completed } = await getAssignmentAnalysis(d, userId, a!._id);
  const analysisId = completed!.run._id;
  const [req] = await listVerifiedRequirements(d, userId, analysisId);
  const { execution } = await createPlanExecution(d, { assignment: a!, analysisId });
  await completeExecution(d, execution, {
    status: "succeeded",
    tasks: [
      {
        title: "Follow the seeded instructions step by step",
        requirementIds: [req!._id.toHexString()],
        dependsOn: [],
        taskType: "required",
        origin: "model",
      },
      {
        title: "Ask a classmate to read it",
        requirementIds: [],
        dependsOn: [0],
        taskType: "suggestion",
        origin: "model",
      },
    ],
    ...fixtureReport("1 required task traces to verified requirements; 1 optional suggestion."),
  });
  if (mode === "stored") return;
  const { tasks } = await getAssignmentPlan(d, userId, a!._id);
  await setTaskStatus(d, userId, tasks[0]!._id, "done");
  const second = await createPlanExecution(d, { assignment: a!, analysisId });
  await interruptExecution(d, second.execution, fixtureReport("Checked."), {
    message: "You've completed 1 of 2 tasks in your current plan. Replace it with a new plan?",
    done: 1,
    total: 2,
    newTasks: 3,
  });
}

/**
 * A conversation as the assistant would store it: the quote is the exact text of the seeded
 * assignment at the cited offsets, and the second answer is the fixed refusal.
 */
async function seedConversation(d: Awaited<ReturnType<typeof db>>, userId: ObjectId) {
  const [assignment] = await listAssignments(d, userId);
  if (!assignment) throw new Error("seed assignments first");
  // The indexed assignment text starts with its title.
  const quote = assignment.title.slice(0, 20);
  const conversation = await createConversation(d, userId, null, "What does the assignment ask?");
  const base = { userId, conversationId: conversation._id, error: null, durationMs: 1000 };
  const meta = { model: "test", embeddingModel: "test", promptVersion: "answer-v2" };
  await addMessage(d, {
    ...base,
    role: "student",
    text: "What does the assignment ask?",
    status: null,
    segments: [],
    model: null,
    embeddingModel: null,
    promptVersion: null,
  });
  await addMessage(d, {
    ...base,
    ...meta,
    role: "assistant",
    text: "It starts with the quoted line.",
    status: "answered",
    segments: [
      {
        text: "It starts with the quoted line.",
        citations: [
          {
            sourceType: "assignment",
            sourceId: assignment._id,
            chunkIndex: 0,
            label: assignment.title,
            quote,
            charStart: 0,
            charEnd: quote.length,
            page: null,
            courseId: assignment.courseId,
            assignmentId: assignment._id,
          },
        ],
      },
    ],
  });
  await addMessage(d, {
    ...base,
    role: "student",
    text: "Who grades it?",
    status: null,
    segments: [],
    model: null,
    embeddingModel: null,
    promptVersion: null,
  });
  await addMessage(d, {
    ...base,
    ...meta,
    role: "assistant",
    text: "I couldn't find this in your materials. Check the course page or ask your instructor.",
    status: "not_in_materials",
    segments: [],
  });
}
