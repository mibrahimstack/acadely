import type { Metadata } from "next";
import { Suspense } from "react";
import { AssignmentsView } from "@/features/assignments/assignments-view";
import { getDemoContext } from "@/features/demo/demo-context";
import { toSummary } from "@/features/demo/demo-data";
import { PageHeader } from "@/features/workspace/page-header";
import { AssignmentListSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Assignments" };

async function DemoAssignments() {
  const { workspace, now, timezone } = await getDemoContext();
  return (
    <AssignmentsView
      items={workspace.assignments.map(toSummary)}
      courses={workspace.courses}
      basePath="/demo"
      now={now}
      timezone={timezone}
    />
  );
}

export default function DemoAssignmentsPage() {
  return (
    <>
      <PageHeader
        title="Assignments"
        description="Every assignment found in your courses, with where it came from and whether it's verified."
      />
      <Suspense fallback={<AssignmentListSkeleton />}>
        <DemoAssignments />
      </Suspense>
    </>
  );
}
