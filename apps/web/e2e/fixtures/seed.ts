import {
  closeMongo,
  createSession,
  deleteUserData,
  findOrCreateUserForGoogle,
  getDb,
  syncCourseListing,
  upsertGoogleAccount,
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
  opts: { connected?: boolean; courses?: string[] } = {},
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
