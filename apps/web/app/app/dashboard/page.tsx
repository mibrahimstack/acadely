import { ArrowRight, GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CapabilityList, ConnectionBadge } from "@/features/account/connection-status";
import {
  getActivity,
  getAssignmentsData,
  getCoursesAndSync,
  getLiveContext,
} from "@/features/app/live-context";
import { SyncPanel } from "@/features/app/sync-panel";
import { DashboardView } from "@/features/dashboard/dashboard-view";
import { DashboardSkeleton } from "@/features/workspace/skeletons";

export const metadata: Metadata = { title: "Dashboard" };

async function Dashboard() {
  const [
    { user, connection, now, timezone, timezoneKnown },
    { details, courses },
    { courses: courseList, lastSync },
    activity,
  ] = await Promise.all([
    getLiveContext(),
    getAssignmentsData(),
    getCoursesAndSync(),
    getActivity(),
  ]);
  const activeCourses = courseList.filter((c) => c.sourceStatus === "available");
  const canSync = connection?.status === "active" && connection.capabilities.courses;

  return (
    <div className="space-y-6">
      <DashboardView
        basePath="/app"
        firstName={user.name.split(" ")[0] ?? user.name}
        now={now}
        timezone={timezone}
        timezoneKnown={timezoneKnown}
        courses={courses}
        assignments={details}
        activity={activity}
        analysisEnabled={false}
        showTasks={false}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GraduationCap className="text-muted-foreground size-4" aria-hidden /> Sync
            </CardTitle>
            <CardDescription>
              {activeCourses.length} active course{activeCourses.length === 1 ? "" : "s"}. Acadely
              also syncs automatically in the background.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <SyncPanel initial={lastSync} canSync={canSync} now={now} />
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/app/courses">
                All courses <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Google Classroom {connection ? <ConnectionBadge status={connection.status} /> : null}
            </CardTitle>
            <CardDescription>{connection ? connection.email : "Not connected"}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {connection && connection.status !== "revoked" ? (
              <CapabilityList capabilities={connection.capabilities} />
            ) : null}
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/app/settings">
                Manage connection <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AppDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
