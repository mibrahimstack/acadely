import { getGoogleAccount } from "@acadely/database";
import { errorGuidance } from "@acadely/google";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { authConfig } from "@/lib/server/auth-config";
import { disconnectGoogle } from "@/lib/server/auth-service";
import { appDb } from "@/lib/server/db";
import { connectionView } from "@/lib/server/views";

/**
 * POST /api/auth/disconnect — revokes Acadely's Google access and deletes stored tokens.
 * Academic data already synced is kept until the student deletes it (docs/database.md).
 */
export async function POST(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const config = authConfig();
  if (!config.configured)
    return apiError("INTEGRATION_NOT_CONNECTED", "Google sign-in isn't configured on this server.");

  const db = await appDb();
  const result = await disconnectGoogle({
    db,
    keyring: config.keyring,
    google: config.google,
    userId: guard.current.user._id,
  });
  if (!result.ok) {
    const guidance =
      result.error in errorGuidance
        ? errorGuidance[result.error as keyof typeof errorGuidance]
        : null;
    return apiError(
      "UPSTREAM_ERROR",
      guidance
        ? `${guidance.title}. Nothing was removed; try again.`
        : "Couldn't reach Google. Nothing was removed; try again.",
      [{ path: "category", issue: result.error }],
    );
  }
  return Response.json({
    connection: connectionView(await getGoogleAccount(db, guard.current.user._id)),
    revokedAtGoogle: result.revokedAtGoogle,
  });
}
