import type { ActivityEntry, AssignmentDetail, CourseSummary } from "@acadely/shared-types";
import { ArrowRight, Bot, CheckCircle2, Cog, User } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CourseTag, DueLabel, VerificationBadge } from "@/features/assignments/badges";
import { compareByDue, isActive, isOverdue, needsReview } from "@/features/assignments/labels";
import { RelativeTime } from "@/features/workspace/relative-time";
import {
  addCalendarDays,
  calendarDateIn,
  deadlineState,
  dueCalendarDate,
  formatCalendarDate,
} from "@/lib/time/deadline";
import { cn } from "@/lib/utils";

interface Props {
  basePath: string;
  firstName: string;
  now: string;
  timezone: string;
  timezoneKnown: boolean;
  courses: CourseSummary[];
  assignments: AssignmentDetail[];
  activity: ActivityEntry[];
  /**
   * False before requirement analysis exists (real app, until Phase 5): "Needs your review: 0"
   * would wrongly imply everything was checked, so the count of unanalyzed work is shown instead.
   */
  analysisEnabled?: boolean;
  /** False until task plans exist (Phase 6): a "0/0 tasks" tile would be meaningless. */
  showTasks?: boolean;
}

function greeting(now: Date, tz: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(
      now,
    ),
  );
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function DashboardView(p: Props) {
  const nowDate = new Date(p.now);
  const courseById = new Map(p.courses.map((c) => [c.id, c]));
  const active = p.assignments.filter(isActive);
  const overdue = active.filter((a) => isOverdue(a, nowDate, p.timezone));
  const dueThisWeek = active.filter((a) => {
    const s = deadlineState(a.due, nowDate, p.timezone);
    return s === "due_today" || s === "due_soon";
  });
  const review = p.assignments.filter(needsReview);
  const unanalyzed = active.filter((a) => a.verificationStatus === "pending").length;
  const tasksDone = p.assignments.reduce((n, a) => n + a.taskProgress.done, 0);
  const tasksTotal = p.assignments.reduce((n, a) => n + a.taskProgress.total, 0);
  const upcoming = active
    .filter((a) => a.due && !isOverdue(a, nowDate, p.timezone))
    .sort(compareByDue(p.timezone))
    .slice(0, 5);

  const stats = [
    { label: "Active assignments", value: active.length, hint: "Open and still in Classroom" },
    { label: "Due in 7 days", value: dueThisWeek.length, hint: "Including today" },
    {
      label: "Overdue",
      value: overdue.length,
      hint: "Past due, not turned in",
      tone: overdue.length ? "text-destructive" : undefined,
    },
    {
      label: "Needs your review",
      value: review.length,
      hint: unanalyzed
        ? `Of analyzed work; ${unanalyzed} not analyzed yet`
        : "Ambiguities, conflicts, failed checks",
      tone: review.length ? "text-warning" : undefined,
    },
    { label: "Tasks done", value: `${tasksDone}/${tasksTotal}`, hint: "Across all task plans" },
  ].filter((s) => (s.label === "Tasks done" ? (p.showTasks ?? true) : true));
  const analysisEnabled = p.analysisEnabled ?? true;
  if (!analysisEnabled) {
    const i = stats.findIndex((s) => s.label === "Needs your review");
    stats[i] = {
      label: "Awaiting analysis",
      value: unanalyzed,
      hint: "Requirement analysis arrives in the next phase",
      tone: undefined,
    };
  }

  return (
    <div className="settle space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">
          {greeting(nowDate, p.timezone)}, {p.firstName}
        </h1>
        <p className="text-muted-foreground text-sm">
          {formatCalendarDate(calendarDateIn(nowDate, p.timezone), {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}{" "}
          · Times shown in {p.timezone}
          {p.timezoneKnown ? "" : " (detecting your time zone…)"}
        </p>
      </div>

      <section
        aria-label="Summary"
        // One ruled strip, not separate cards: hairlines are the grid gap showing through.
        className={cn(
          "bg-border ring-foreground/10 grid grid-cols-2 gap-px overflow-hidden rounded-xl ring-1",
          stats.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4",
        )}
      >
        {stats.map((s) => (
          <div key={s.label} className="bg-card space-y-1.5 p-4 last:odd:max-lg:col-span-2">
            <p className="text-sm font-medium">{s.label}</p>
            <p className={cn("text-4xl font-bold tracking-tight tabular-nums", s.tone)}>
              {s.value}
            </p>
            <p className="text-muted-foreground text-xs">{s.hint}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          {overdue.length > 0 ? (
            <Card className="border-destructive/30">
              <CardHeader>
                <CardTitle className="text-destructive">Overdue</CardTitle>
                <CardDescription>Past their deadline and not turned in.</CardDescription>
              </CardHeader>
              <CardContent>
                <AssignmentRows items={overdue} {...p} courseById={courseById} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div className="space-y-1.5">
                <CardTitle>Upcoming deadlines</CardTitle>
                <CardDescription>Next five, earliest first.</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href={`${p.basePath}/assignments`}>
                  All assignments <ArrowRight />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {upcoming.length ? (
                <AssignmentRows items={upcoming} {...p} courseById={courseById} />
              ) : (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  No upcoming deadlines.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Needs your review</CardTitle>
              <CardDescription>Acadely won’t resolve these on its own.</CardDescription>
            </CardHeader>
            <CardContent>
              {review.length ? (
                <ul className="divide-y">
                  {review.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={`${p.basePath}/assignments/${a.id}`}
                        className="group hover:bg-muted/60 -mx-2 flex flex-col gap-1.5 rounded-md px-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="truncate text-sm font-medium">
                            <span className="marker marker-hover">{a.title}</span>
                          </p>
                          <CourseTag course={courseById.get(a.courseId)} />
                        </div>
                        <VerificationBadge status={a.verificationStatus} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : analysisEnabled ? (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  {unanalyzed
                    ? `Nothing analyzed needs review. ${unanalyzed} active assignment${unanalyzed === 1 ? " hasn’t" : "s haven’t"} been analyzed yet: open one and choose Analyze.`
                    : "Nothing needs review."}
                </p>
              ) : (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  Assignments haven’t been analyzed yet, so there’s nothing to review. Analysis
                  (requirements with evidence, ambiguities, conflicts) arrives in the next phase.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <WeekStrip {...p} />
          <ActivityCard activity={p.activity} now={p.now} basePath={p.basePath} />
        </div>
      </div>
    </div>
  );
}

function AssignmentRows({
  items,
  courseById,
  basePath,
  now,
  timezone,
}: Props & { items: AssignmentDetail[]; courseById: Map<string, CourseSummary> }) {
  return (
    <ul className="divide-y">
      {items.map((a) => (
        <li key={a.id}>
          <Link
            href={`${basePath}/assignments/${a.id}`}
            className="group hover:bg-muted/60 -mx-2 flex flex-col gap-1.5 rounded-md px-2 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-medium">
                <span className="marker marker-hover">{a.title}</span>
              </p>
              <CourseTag course={courseById.get(a.courseId)} />
            </div>
            <DueLabel
              due={a.due}
              now={now}
              timezone={timezone}
              className="shrink-0 text-xs sm:text-sm"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function WeekStrip({ assignments, now, timezone, basePath, courses }: Props) {
  const today = calendarDateIn(new Date(now), timezone);
  const days = Array.from({ length: 7 }, (_, i) => addCalendarDays(today, i));
  const color = new Map(courses.map((c) => [c.id, c.color]));
  const byDay = new Map<string, AssignmentDetail[]>();
  for (const a of assignments.filter(isActive)) {
    if (!a.due) continue;
    const d = dueCalendarDate(a.due, timezone);
    byDay.set(d, [...(byDay.get(d) ?? []), a]);
  }
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="space-y-1.5">
          <CardTitle>Next 7 days</CardTitle>
          <CardDescription>Deadlines per day.</CardDescription>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`${basePath}/calendar`}>
            Calendar <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <ol className="grid grid-cols-7 gap-1 text-center">
          {days.map((d) => {
            const items = byDay.get(d) ?? [];
            return (
              <li
                key={d}
                className={cn(
                  "rounded-md py-2",
                  d === today ? "bg-highlight text-highlight-foreground" : "bg-muted/60",
                )}
                aria-label={`${formatCalendarDate(d)}: ${items.length} deadline${items.length === 1 ? "" : "s"}`}
              >
                <p
                  className={cn(
                    "text-[11px] font-medium",
                    d === today ? "text-inherit" : "text-muted-foreground",
                  )}
                >
                  {formatCalendarDate(d, { weekday: "short", month: undefined, day: undefined })}
                </p>
                <p className="text-sm font-semibold tabular-nums">{Number(d.slice(8))}</p>
                <div className="mt-1 flex min-h-2 flex-wrap justify-center gap-0.5 px-1">
                  {items.map((a) => (
                    <span
                      key={a.id}
                      className="size-2 rounded-full dark:brightness-150"
                      style={{ backgroundColor: color.get(a.courseId) }}
                    />
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

const actorIcon = { agent: Bot, student: User, system: Cog } as const;
const actorLabel = { agent: "Agent", student: "You", system: "System" } as const;

function ActivityCard({
  activity,
  now,
  basePath,
}: {
  activity: ActivityEntry[];
  now: string;
  basePath: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>What the agent, the system and you did.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {activity.slice(0, 6).map((e) => {
            const Icon = actorIcon[e.actor];
            const body = (
              <>
                <p className="text-sm">{e.description}</p>
                <p className="text-muted-foreground flex items-center gap-2 text-xs">
                  <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                    {actorLabel[e.actor]}
                  </Badge>
                  <RelativeTime iso={e.at} now={now} />
                  {e.status === "failed" ? <span className="text-destructive">failed</span> : null}
                  {e.status === "pending" ? (
                    <span className="text-warning">waiting on you</span>
                  ) : null}
                </p>
              </>
            );
            return (
              <li key={e.id} className="flex gap-3">
                <span className="bg-muted flex size-7 shrink-0 items-center justify-center rounded-full">
                  {e.status === "succeeded" && e.actor === "student" ? (
                    <CheckCircle2 className="text-success size-3.5" aria-hidden />
                  ) : (
                    <Icon className="text-muted-foreground size-3.5" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 space-y-1">
                  {e.relatedAssignmentId ? (
                    <Link
                      href={`${basePath}/assignments/${e.relatedAssignmentId}`}
                      className="block hover:underline"
                    >
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
