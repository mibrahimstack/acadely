import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getAssignmentsData, getCoursesAndSync, getLiveContext } from "@/features/app/live-context";
import { SyncPanel } from "@/features/app/sync-panel";
import { AssignmentsView } from "@/features/assignments/assignments-view";
import { PageHeader } from "@/features/workspace/page-header";
import { AssignmentListSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Assignments" };

async function Assignments() {
  const [{ now, timezone, connection }, { summaries, courses }, { lastSync }] = await Promise.all([
    getLiveContext(),
    getAssignmentsData(),
    getCoursesAndSync(),
  ]);
  const canSync = connection?.status === "active" && connection.capabilities.courses;
  return (
    <div className="space-y-4">
      <SyncPanel initial={lastSync} canSync={canSync} now={now} />
      {summaries.length ? (
        <AssignmentsView
          items={summaries}
          courses={courses}
          basePath="/app"
          now={now}
          timezone={timezone}
        />
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <ListChecks className="text-muted-foreground size-8" aria-hidden />
          <p className="font-medium">No assignments yet</p>
          <p className="text-muted-foreground max-w-md text-sm">
            {connection?.capabilities.coursework === false
              ? "Coursework access wasn’t granted, so Acadely can’t see your assignments. Reconnect Google and allow it."
              : "Run a sync to fetch your coursework from Google Classroom. Courses with no posted work won’t show anything."}
          </p>
        </div>
      )}
    </div>
  );
}

export default function AssignmentsPage() {
  return (
    <>
      <PageHeader
        title="Assignments"
        description="Coursework from your Classroom courses, with where it came from. Removed work is kept and marked, never silently deleted."
      />
      <Suspense fallback={<AssignmentListSkeleton />}>
        <Assignments />
      </Suspense>
    </>
  );
}
