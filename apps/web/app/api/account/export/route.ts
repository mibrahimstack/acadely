import { exportUserData } from "@acadely/database";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";

/** GET /api/account/export — everything stored about the student, as a JSON download (no tokens). */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const data = await exportUserData(await appDb(), guard.current.user._id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="acadely-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
