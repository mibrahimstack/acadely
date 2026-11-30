import {
  closeMongo,
  createSession,
  deleteUserData,
  findOrCreateUserForGoogle,
  getDb,
  listCourses,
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
  opts: { connected?: boolean; courses?: string[]; assignments?: boolean } = {},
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
      ],
    });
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
      if (opts.assignments) await seedAssignments(d, user._id, accountId);
    }
  }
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
    description: `Seeded instructions for ${title}.`,
    due: due(day),
    sourceUrl: null,
    providerCreatedAt: null,
    providerUpdatedAt: null,
    workType: "ASSIGNMENT",
    maxPoints: 20,
    state: "PUBLISHED",
    materials: [{ kind: "drive", id: "f1", title: "spec.pdf", url: null }],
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
