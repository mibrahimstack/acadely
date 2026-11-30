import { ExternalLink, GraduationCap, Unlink } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getCoursesAndSync, getLiveContext } from "@/features/app/live-context";
import { SyncPanel } from "@/features/app/sync-panel";
import { PageHeader } from "@/features/workspace/page-header";
import { AssignmentListSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Courses" };

async function Courses() {
  const [{ connection, now }, { courses, lastSync }] = await Promise.all([
    getLiveContext(),
    getCoursesAndSync(),
  ]);
  const canSync = connection?.status === "active" && connection.capabilities.courses;

  return (
    <div className="space-y-4">
      <SyncPanel initial={lastSync} canSync={canSync} now={now} />
      {courses.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {courses.map((c) => (
            <li key={c.id} className="grid">
              <Card className="gap-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-medium leading-snug">{c.name}</h2>
                  {c.sourceStatus === "unavailable" ? (
                    <Badge variant="outline" className="text-muted-foreground shrink-0">
                      <Unlink aria-hidden /> No longer in Classroom
                    </Badge>
                  ) : null}
                </div>
                {c.section || c.room ? (
                  <p className="text-muted-foreground text-sm">
                    {[c.section, c.room && `Room ${c.room}`].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {c.description ? (
                  <p className="text-muted-foreground line-clamp-2 text-sm">{c.description}</p>
                ) : null}
                {c.sourceUrl ? (
                  <Button asChild variant="ghost" size="sm" className="-ml-2 w-fit">
                    <a href={c.sourceUrl} target="_blank" rel="noreferrer">
                      Open in Classroom <ExternalLink />
                    </a>
                  </Button>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <GraduationCap className="text-muted-foreground size-8" aria-hidden />
          <p className="font-medium">
            {lastSync?.status === "succeeded"
              ? "No active courses in this Google account"
              : "No courses synced yet"}
          </p>
          <p className="text-muted-foreground max-w-md text-sm">
            {lastSync?.status === "succeeded"
              ? "Google Classroom returned no courses where you’re enrolled as a student. If you expected some, check you signed in with your school account."
              : "Run a sync to fetch the courses you’re enrolled in."}
          </p>
        </div>
      )}
    </div>
  );
}

export default function CoursesPage() {
  return (
    <>
      <PageHeader
        title="Courses"
        description="Courses you’re enrolled in on Google Classroom. Removed courses are kept and marked, never silently deleted."
      />
      <Suspense fallback={<AssignmentListSkeleton />}>
        <Courses />
      </Suspense>
    </>
  );
}
