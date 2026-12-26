"use client";

import type { AssignmentSummary, CourseSummary } from "@acadely/shared-types";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { isActive } from "@/features/assignments/labels";
import { addMonths, monthGrid, weekDays } from "@/lib/time/calendar";
import {
  addCalendarDays,
  calendarDateIn,
  deadlineState,
  dueCalendarDate,
  formatCalendarDate,
} from "@/lib/time/deadline";
import { cn } from "@/lib/utils";

type View = "month" | "week";
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({
  items,
  courses,
  basePath,
  now,
  timezone,
}: {
  items: AssignmentSummary[];
  courses: CourseSummary[];
  basePath: string;
  now: string;
  timezone: string;
}) {
  const nowDate = new Date(now);
  const today = calendarDateIn(nowDate, timezone);
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(today);
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  // Removed coursework isn't shown; submitted work is shown, dimmed.
  const byDay = useMemo(() => {
    const map = new Map<string, AssignmentSummary[]>();
    for (const a of items) {
      if (!a.due || a.sourceStatus !== "available") continue;
      const day = dueCalendarDate(a.due, timezone);
      map.set(day, [...(map.get(day) ?? []), a]);
    }
    return map;
  }, [items, timezone]);
  const undated = items.filter((a) => !a.due && isActive(a));

  const move = (dir: 1 | -1) =>
    setAnchor((d) => (view === "month" ? addMonths(d, dir) : addCalendarDays(d, 7 * dir)));
  const days = view === "week" ? weekDays(anchor) : null;
  const title =
    view === "month"
      ? formatCalendarDate(anchor, {
          weekday: undefined,
          day: undefined,
          month: "long",
          year: "numeric",
        })
      : `${formatCalendarDate(days![0]!, { weekday: undefined })} – ${formatCalendarDate(days![6]!, { weekday: undefined, year: "numeric" })}`;

  const timeLabel = (a: AssignmentSummary) =>
    a.due?.instant
      ? new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          hour: "numeric",
          minute: "2-digit",
        }).format(new Date(a.due.instant))
      : a.due
        ? "date only"
        : "no due date";

  const Chip = ({ a, detailed }: { a: AssignmentSummary; detailed?: boolean }) => {
    const course = courseById.get(a.courseId);
    const open = isActive(a);
    const overdue = open && deadlineState(a.due, nowDate, timezone) === "overdue";
    return (
      <Link
        href={`${basePath}/assignments/${a.id}`}
        title={`${a.title} · ${course?.name ?? ""} · ${timeLabel(a)}`}
        className={cn(
          "hover:bg-muted flex items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-xs transition-colors",
          // Muted color + strikethrough (not opacity) keeps WCAG AA contrast.
          !open && "text-muted-foreground line-through",
          overdue && "text-destructive",
        )}
      >
        <span
          className="mt-1 size-1.5 shrink-0 rounded-full dark:brightness-150"
          style={{ backgroundColor: course?.color }}
          aria-hidden
        />
        <span className="min-w-0">
          <span className={cn("block truncate", detailed && "whitespace-normal")}>{a.title}</span>
          <span className="text-muted-foreground block">
            {timeLabel(a)}
            {!open ? " · done" : overdue ? " · overdue" : ""}
          </span>
        </span>
      </Link>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            onClick={() => move(-1)}
            aria-label={`Previous ${view}`}
          >
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" onClick={() => move(1)} aria-label={`Next ${view}`}>
            <ChevronRight />
          </Button>
          <Button variant="outline" onClick={() => setAnchor(today)} disabled={anchor === today}>
            Today
          </Button>
        </div>
        <h2 className="text-lg font-semibold" aria-live="polite">
          {title}
        </h2>
        <ToggleGroup
          type="single"
          variant="outline"
          value={view}
          onValueChange={(v) => v && setView(v as View)}
          className="ml-auto"
          aria-label="Calendar view"
        >
          <ToggleGroupItem value="month">Month</ToggleGroupItem>
          <ToggleGroupItem value="week">Week</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <p className="text-muted-foreground text-xs">
        Shown in {timezone}. Date-only deadlines appear on their date with no time.
      </p>

      {view === "month" ? (
        <div className="overflow-hidden rounded-xl border" role="grid" aria-label={title}>
          <div className="bg-muted/50 grid grid-cols-7 border-b" role="row">
            {WEEKDAY_LABELS.map((d) => (
              <div
                key={d}
                role="columnheader"
                className="text-muted-foreground px-2 py-2 text-xs font-medium"
              >
                {d}
              </div>
            ))}
          </div>
          {monthGrid(anchor).map((week) => (
            <div key={week[0]} className="grid grid-cols-7 border-b last:border-b-0" role="row">
              {week.map((day) => {
                const inMonth = day.slice(0, 7) === anchor.slice(0, 7);
                const list = byDay.get(day) ?? [];
                return (
                  <div
                    key={day}
                    role="gridcell"
                    className={cn(
                      "min-h-24 border-r p-1 last:border-r-0",
                      !inMonth && "bg-muted/30",
                    )}
                  >
                    <span className="sr-only">{formatCalendarDate(day, { year: "numeric" })}</span>
                    <span
                      aria-hidden
                      className={cn(
                        "inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
                        day === today && "bg-primary text-primary-foreground font-semibold",
                        !inMonth && day !== today && "text-muted-foreground",
                      )}
                    >
                      {Number(day.slice(8))}
                    </span>
                    <div className="mt-0.5 space-y-0.5">
                      {list.map((a) => (
                        <Chip key={a.id} a={a} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <ol className="grid gap-2 md:grid-cols-7">
          {days!.map((day, i) => {
            const list = byDay.get(day) ?? [];
            return (
              <li
                key={day}
                className={cn(
                  "min-h-40 rounded-xl border p-2",
                  day === today && "border-primary/50 bg-accent/30",
                )}
              >
                <p className="text-muted-foreground text-xs font-medium">
                  {WEEKDAY_LABELS[i]}{" "}
                  <span
                    className={cn("text-foreground", day === today && "text-primary font-semibold")}
                  >
                    {Number(day.slice(8))}
                  </span>
                </p>
                <div className="mt-2 space-y-1">
                  {list.length ? (
                    list.map((a) => <Chip key={a.id} a={a} detailed />)
                  ) : (
                    <p className="text-muted-foreground px-1.5 text-xs">No deadlines</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {undated.length ? (
        <section className="rounded-xl border border-dashed p-4">
          <h3 className="text-sm font-medium">No due date in source ({undated.length})</h3>
          <p className="text-muted-foreground mb-2 text-xs">
            These can’t be placed on the calendar. Acadely doesn’t estimate deadlines.
          </p>
          <div className="flex flex-wrap gap-1">
            {undated.map((a) => (
              <Chip key={a.id} a={a} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
