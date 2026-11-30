import { latestSyncRun } from "@acadely/database";
import { classroomCapabilities } from "@acadely/google";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";
import { enqueueCourseSync } from "@/lib/server/sync";
import { syncRunView } from "@/lib/server/views";

/** GET /api/courses/sync — status of the latest sync run (the UI polls this). */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const run = await latestSyncRun(await appDb(), guard.current.user._id);
  return Response.json({ run: syncRunView(run) }, { headers: { "Cache-Control": "no-store" } });
}

/** POST /api/courses/sync — queue a course sync now. 202; deduplicated per minute. */
export async function POST(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.sync });
  if (!guard.ok) return guard.response;
  const { account } = guard.current;
  if (!account || account.connectionStatus === "revoked") {
    return apiError("INTEGRATION_NOT_CONNECTED", "Connect your Google account first.");
  }
  if (account.connectionStatus === "needs_reauth") {
    return apiError(
      "INTEGRATION_NOT_CONNECTED",
      "Your Google connection needs to be renewed. Reconnect to sync.",
    );
  }
  if (!classroomCapabilities(account.grantedScopes).courses) {
    return apiError(
      "SCOPE_NOT_GRANTED",
      "Classroom course access wasn't granted. Reconnect and allow it.",
    );
  }
  try {
    await enqueueCourseSync(guard.current.user._id, "student");
  } catch {
    return apiError("UPSTREAM_ERROR", "The sync queue is unavailable. Try again shortly.", [
      { path: "service", issue: "redis" },
    ]);
  }
  return Response.json({ queued: true }, { status: 202 });
}
