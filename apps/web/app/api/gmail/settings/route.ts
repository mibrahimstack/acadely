import { getGoogleAccount, recordAudit, saveGmailSettings } from "@acadely/database";
import { gmailGranted } from "@acadely/google";
import { gmailSettingsSchema } from "@acadely/validation";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";
import { enqueueGmailScan } from "@/lib/server/sync";

/**
 * PUT /api/gmail/settings {enabled, domains}: which school domains to read. Turning it on
 * needs Gmail access granted first (GET /api/auth/google?intent=connect_gmail).
 */
export async function PUT(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = gmailSettingsSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const db = await appDb();
  const userId = guard.current.user._id;
  if (parsed.data.enabled) {
    const account = await getGoogleAccount(db, userId);
    if (!account || account.connectionStatus !== "active")
      return apiError("INTEGRATION_NOT_CONNECTED", "Google isn't connected.");
    if (!gmailGranted(account.grantedScopes))
      return apiError("SCOPE_NOT_GRANTED", "Gmail access hasn't been granted yet.");
  }
  const gmail = await saveGmailSettings(db, userId, parsed.data);
  if (!gmail) return apiError("NOT_FOUND", "Account not found.");
  await recordAudit(db, {
    userId,
    action: "gmail.settings_updated",
    actor: "student",
    metadata: { enabled: gmail.enabled, domainCount: gmail.domains.length },
  });
  if (gmail.enabled) await enqueueGmailScan(userId).catch(() => undefined);
  return Response.json({ gmail });
}
