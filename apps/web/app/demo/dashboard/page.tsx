import type { Metadata } from "next";
import { Suspense } from "react";
import { getDemoContext } from "@/features/demo/demo-context";
import { DashboardView } from "@/features/dashboard/dashboard-view";
import { DashboardSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Dashboard" };

async function DemoDashboard() {
  const { workspace, now, timezone, timezoneKnown } = await getDemoContext();
  return (
    <DashboardView
      basePath="/demo"
      firstName={workspace.profile.name.split(" ")[0] ?? workspace.profile.name}
      now={now}
      timezone={timezone}
      timezoneKnown={timezoneKnown}
      courses={workspace.courses}
      assignments={workspace.assignments}
      activity={workspace.activity}
    />
  );
}

export default function DemoDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DemoDashboard />
    </Suspense>
  );
}
