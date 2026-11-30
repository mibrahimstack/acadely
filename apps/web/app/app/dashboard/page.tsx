import { ArrowRight, GraduationCap, ListChecks } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CapabilityList, ConnectionBadge } from "@/features/account/connection-status";
import { getCoursesAndSync, getLiveContext } from "@/features/app/live-context";
import { SyncPanel } from "@/features/app/sync-panel";
import { DashboardSkeleton } from "@/features/workspace/skeletons";
import { calendarDateIn, formatCalendarDate } from "@/lib/time/deadline";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(now: Date, tz: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(
      now,
    ),
  );
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

async function Dashboard() {
  const [{ user, connection, now, timezone, timezoneKnown }, { courses, lastSync }] =
    await Promise.all([getLiveContext(), getCoursesAndSync()]);
  const nowDate = new Date(now);
  const active = courses.filter((c) => c.sourceStatus === "available");
  const canSync = connection?.status === "active" && connection.capabilities.courses;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting(nowDate, timezone)}, {user.name.split(" ")[0]}
        </h1>
        <p className="text-muted-foreground text-sm">
          {formatCalendarDate(calendarDateIn(nowDate, timezone), {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}{" "}
          · Times shown in {timezone}
          {timezoneKnown ? "" : " (detecting your time zone…)"}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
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

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GraduationCap className="text-muted-foreground size-4" aria-hidden /> Courses
            </CardTitle>
            <CardDescription>
              {lastSync?.status === "succeeded"
                ? `${active.length} active course${active.length === 1 ? "" : "s"} found in Classroom.`
                : "Your enrolled courses appear here after the first sync."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <SyncPanel initial={lastSync} canSync={canSync} now={now} />
            {active.length ? (
              <ul className="text-sm">
                {active.slice(0, 5).map((c) => (
                  <li key={c.id} className="truncate py-0.5">
                    {c.name}
                    {c.section ? (
                      <span className="text-muted-foreground"> · {c.section}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/app/courses">
                All courses <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="border-dashed">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListChecks className="text-muted-foreground size-4" aria-hidden /> Assignments are next
          </CardTitle>
          <CardDescription>
            Acadely can now read your courses. Syncing assignments, deadlines and requirements is
            the next development phase. Until then, the demo shows what this dashboard will look
            like.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/demo/dashboard">Preview with sample data</Link>
          </Button>
        </CardContent>
      </Card>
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
