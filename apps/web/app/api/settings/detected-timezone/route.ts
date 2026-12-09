import { setDetectedTimezone } from "@acadely/database";
import { z } from "zod";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";
import { isValidTimeZone } from "@/lib/time/deadline";

const bodySchema = z.object({
  timezone: z.string().max(64).refine(isValidTimeZone, "Unknown time zone"),
});

/**
 * POST /api/settings/detected-timezone: the zone the browser reports, so background
 * reminders and summaries use the student's calendar day. A zone chosen in Settings takes
 * precedence and is not changed. 204.
 */
export async function POST(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  await setDetectedTimezone(await appDb(), guard.current.user._id, parsed.data.timezone);
  return new Response(null, { status: 204 });
}
