import { deleteUserData, hasIndexedSources } from "@acadely/database";
import { cookies } from "next/headers";
import { z } from "zod";
import { aiEngine } from "@/lib/server/analysis";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { authConfig } from "@/lib/server/auth-config";
import { disconnectGoogle } from "@/lib/server/auth-service";
import { CSRF_COOKIE, SESSION_COOKIE } from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";

const deleteBody = z.object({ confirm: z.string() });

/**
 * DELETE /api/account { confirm: "<account email>" }
 * Revokes Google access first, then deletes all of the student's data. If Google can't be
 * reached, nothing is deleted (otherwise the grant would outlive the account).
 */
export async function DELETE(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const parsed = deleteBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const { user } = guard.current;
  if (parsed.data.confirm.trim().toLowerCase() !== user.email.toLowerCase()) {
    return apiError("VALIDATION_ERROR", "Type your account email exactly to confirm.", [
      { path: "confirm", issue: "Doesn't match your email" },
    ]);
  }

  const db = await appDb();
  const config = authConfig();
  const connected = guard.current.account && guard.current.account.connectionStatus !== "revoked";
  if (connected && !config.configured) {
    // Deleting the tokens without revoking them would leave Google's grant in place.
    return apiError(
      "UPSTREAM_ERROR",
      "Google access can't be revoked right now (sign-in isn't configured), so nothing was deleted.",
    );
  }
  if (connected && config.configured) {
    const revoked = await disconnectGoogle({
      db,
      keyring: config.keyring,
      google: config.google,
      userId: user._id,
    });
    if (!revoked.ok) {
      return apiError(
        "UPSTREAM_ERROR",
        "Couldn't revoke Google access, so nothing was deleted. Try again shortly.",
      );
    }
  }
  // Passages indexed for the assistant are also stored as vectors (with their text) in
  // Qdrant. Remove them first; if that fails, nothing is deleted, so none are orphaned.
  if (await hasIndexedSources(db, user._id)) {
    try {
      await aiEngine().indexDelete(user._id.toHexString(), null);
    } catch {
      return apiError(
        "UPSTREAM_ERROR",
        "Couldn't remove your assistant index right now, so nothing was deleted. Try again shortly.",
      );
    }
  }
  await deleteUserData(db, user._id);
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(CSRF_COOKIE);
  return new Response(null, { status: 204 });
}
