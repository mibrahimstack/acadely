import "server-only";
import {
  findSession,
  getGoogleAccount,
  getUser,
  type PublicConnectedAccount,
  type UserDoc,
} from "@acadely/database";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { appDb } from "./db";
import { SESSION_COOKIE } from "./cookies";

export interface CurrentUser {
  user: UserDoc;
  account: PublicConnectedAccount | null;
}

/**
 * Data Access Layer entry point: the only place the session cookie is turned into a user.
 * Memoized per request. Must be called inside a <Suspense> boundary (reads cookies).
 */
export const getOptionalUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await appDb();
  const session = await findSession(db, token);
  if (!session) return null;
  const user = await getUser(db, session.userId);
  if (!user) return null;
  return { user, account: await getGoogleAccount(db, user._id) };
});

/** For pages: redirects to sign-in when there's no valid session. */
export async function requireUser(): Promise<CurrentUser> {
  const current = await getOptionalUser();
  if (!current) redirect("/signin");
  return current;
}
