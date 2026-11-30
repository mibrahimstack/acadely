import { updateUserSettings } from "@acadely/database";
import { settingsSchema } from "@acadely/validation";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";
import { userView } from "@/lib/server/views";

/** GET /api/settings */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  return Response.json(
    { user: userView(guard.current.user) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** PATCH /api/settings — validated with the same schema as the settings form. */
export async function PATCH(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const s = parsed.data;
  const updated = await updateUserSettings(await appDb(), guard.current.user._id, {
    name: s.displayName,
    timezone: s.timezone,
    preferences: { notifications: s.notifications, ai: s.ai },
  });
  if (!updated) return apiError("NOT_FOUND", "Account not found.");
  return Response.json({ user: userView(updated) });
}
