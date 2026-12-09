import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { limits } from "@/lib/server/rate-limit";
import { enqueueGmailScan } from "@/lib/server/sync";

/** POST /api/gmail/scan: 202; queues a scan now (deduplicated per minute). */
export async function POST(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  if (!guard.current.user.gmail?.enabled)
    return apiError("INTEGRATION_NOT_CONNECTED", "Gmail deadline checks are off.");
  await enqueueGmailScan(guard.current.user._id);
  return Response.json({ queued: true }, { status: 202 });
}
