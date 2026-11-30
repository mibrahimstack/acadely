import type { Metadata } from "next";
import { Suspense } from "react";
import { getAssignmentsData, getLiveContext } from "@/features/app/live-context";
import { CalendarView } from "@/features/calendar/calendar-view";
import { PageHeader } from "@/features/workspace/page-header";
import { CalendarSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Calendar" };

async function Calendar() {
  const [{ now, timezone }, { summaries, courses }] = await Promise.all([
    getLiveContext(),
    getAssignmentsData(),
  ]);
  return (
    <CalendarView
      items={summaries}
      courses={courses}
      basePath="/app"
      now={now}
      timezone={timezone}
    />
  );
}

export default function CalendarPage() {
  return (
    <>
      <PageHeader
        title="Calendar"
        description="Your Classroom deadlines by day. Reminder scheduling arrives with deadline monitoring (Phase 8)."
      />
      <Suspense fallback={<CalendarSkeleton />}>
        <Calendar />
      </Suspense>
    </>
  );
}
