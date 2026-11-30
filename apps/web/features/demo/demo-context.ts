import "server-only";
import { connection } from "next/server";
import { cache } from "react";
import { getStudentTimeZone } from "@/lib/server/student-timezone";
import { buildDemoWorkspace, type DemoWorkspace } from "./demo-data";

export interface WorkspaceContext {
  /** Request time as ISO; passed to client components so server and client agree. */
  now: string;
  timezone: string;
  timezoneKnown: boolean;
  workspace: DemoWorkspace;
}

/** Per-request demo context. Must be called inside a <Suspense> boundary (runtime data). */
export const getDemoContext = cache(async (): Promise<WorkspaceContext> => {
  await connection();
  const { timezone, known } = await getStudentTimeZone();
  const now = new Date();
  return {
    now: now.toISOString(),
    timezone,
    timezoneKnown: known,
    workspace: buildDemoWorkspace(now),
  };
});
