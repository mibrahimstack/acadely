import { EnvValidationError } from "@acadely/validation";
import { connection } from "next/server";
import { checkHealth } from "@/lib/server/health";

/**
 * GET /api/health: public liveness/readiness check.
 * Reports only "ok" | "down" per dependency. Failure details go to server logs.
 */
export async function GET() {
  await connection(); // always evaluate at request time, never prerender
  try {
    const report = await checkHealth();
    return Response.json(report, {
      status: report.status === "ok" ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof EnvValidationError) {
      // Variable names only, never values.
      console.error(`[health] configuration invalid: ${error.variables.join(", ")}`);
      return Response.json(
        { status: "down", services: { config: "down" }, checkedAt: new Date().toISOString() },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    throw error;
  }
}
