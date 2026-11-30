import { connection } from "next/server";
import { apiError } from "@/lib/server/api-error";
import { getOptionalUser } from "@/lib/server/session";
import { connectionView, userView } from "@/lib/server/views";

/** GET /api/auth/session — the signed-in student and their Google connection (no token data). */
export async function GET() {
  await connection();
  const current = await getOptionalUser();
  if (!current) return apiError("UNAUTHENTICATED", "Not signed in.");
  return Response.json(
    { user: userView(current.user), connection: connectionView(current.account) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
