import { getAssignment } from "@acadely/database";
import { ObjectId } from "mongodb";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/server/auth-config";
import { OAUTH_BINDING_COOKIE, oauthBindingCookieOptions } from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";
import { driveAttachmentIds, startDrivePick } from "@/lib/server/drive-pick";
import { checkRateLimit, clientIp, limits } from "@/lib/server/rate-limit";
import { getOptionalUser } from "@/lib/server/session";

/**
 * GET /api/auth/google/drive?assignment=<id>: opens Google's own file picker, limited to that
 * assignment's Drive attachments. Google returns to the shared OAuth callback with the files
 * the student chose. Only `drive.file` is requested, so nothing else in Drive is readable.
 */
export async function GET(request: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (await checkRateLimit(limits.authStart, clientIp(request.headers)))
    return to("/signin?error=too_many_requests");
  const current = await getOptionalUser();
  if (!current) return to("/signin?error=state_invalid");

  const id = request.nextUrl.searchParams.get("assignment") ?? "";
  const db = await appDb();
  const assignment = ObjectId.isValid(id)
    ? await getAssignment(db, current.user._id, new ObjectId(id))
    : null;
  if (!assignment) return to("/app/assignments");
  if (!driveAttachmentIds(assignment).length)
    return to(`/app/assignments/${assignment._id.toHexString()}`);

  const config = authConfig();
  if (!config.configured) return to("/signin?error=not_configured");

  const { url, browserBinding } = await startDrivePick({
    db,
    keyring: config.keyring,
    google: config.google,
    userId: current.user._id,
    assignment,
    ...(current.account?.email ? { loginHint: current.account.email } : {}),
  });
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_BINDING_COOKIE, browserBinding, oauthBindingCookieOptions());
  return res;
}
