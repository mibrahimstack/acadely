import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarView } from "@/features/calendar/calendar-view";
import { getDemoContext } from "@/features/demo/demo-context";
import { toSummary } from "@/features/demo/demo-data";
import { PageHeader } from "@/features/workspace/page-header";
import { CalendarSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Calendar" };

async function DemoCalendar() {
  const { workspace, now, timezone } = await getDemoContext();
  return (
    <CalendarView
      items={workspace.assignments.map(toSummary)}
      courses={workspace.courses}
      basePath="/demo"
      now={now}
      timezone={timezone}
    />
  );
}

export default function DemoCalendarPage() {
  return (
    <>
      <PageHeader
        title="Calendar"
        description="Deadlines by day. Reminder settings arrive with deadline monitoring (Phase 8)."
      />
      <Suspense fallback={<CalendarSkeleton />}>
        <DemoCalendar />
      </Suspense>
    </>
  );
}
