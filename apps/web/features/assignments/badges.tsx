import type {
  AssignmentStatus,
  CourseSummary,
  DueDate,
  SourceStatus,
  VerificationStatus,
} from "@acadely/shared-types";
import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  CircleDashed,
  CircleHelp,
  Clock,
  FileQuestion,
  GitCompareArrows,
  Unlink,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { deadlineState, formatDue, type DeadlineState } from "@/lib/time/deadline";
import { cn } from "@/lib/utils";
import { statusLabel, verificationHelp, verificationLabel } from "./labels";

const verificationStyle: Record<VerificationStatus, { className: string; icon: typeof Clock }> = {
  pending: { className: "bg-muted text-muted-foreground", icon: CircleDashed },
  analyzed: { className: "bg-success-soft text-success", icon: CheckCircle2 },
  needs_clarification: { className: "bg-warning-soft text-warning", icon: CircleHelp },
  conflict: { className: "bg-warning-soft text-warning", icon: GitCompareArrows },
  no_instructions: { className: "bg-warning-soft text-warning", icon: FileQuestion },
  validation_failed: { className: "bg-destructive-soft text-destructive", icon: XCircle },
};

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const { className, icon: Icon } = verificationStyle[status];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge className={cn("border-transparent", className)} tabIndex={0}>
          <Icon aria-hidden />
          {verificationLabel[status]}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">{verificationHelp[status]}</TooltipContent>
    </Tooltip>
  );
}

export function StatusBadge({ status }: { status: AssignmentStatus }) {
  const done = status === "turned_in" || status === "returned" || status === "completed_by_student";
  return (
    <Badge variant="outline" className={cn(done && "text-success")}>
      {statusLabel[status]}
    </Badge>
  );
}

export function SourceStatusBadge({ status }: { status: SourceStatus }) {
  if (status === "available") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className="text-muted-foreground" tabIndex={0}>
          <Unlink aria-hidden />
          Removed from Classroom
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-60">
        This coursework no longer appears in Classroom. Acadely keeps the last version it saw and
        never deletes it silently.
      </TooltipContent>
    </Tooltip>
  );
}

const deadlineTone: Record<DeadlineState, string> = {
  none: "text-muted-foreground",
  overdue: "text-destructive",
  due_today: "text-warning",
  due_soon: "text-foreground",
  upcoming: "text-muted-foreground",
};

/** Due date in the student's zone. Date-only deadlines say so instead of showing a time. */
export function DueLabel({
  due,
  now,
  timezone,
  open = true,
  className,
}: {
  due: DueDate | null;
  now: string;
  timezone: string;
  open?: boolean;
  className?: string;
}) {
  if (!due) {
    return (
      <span
        className={cn("text-muted-foreground inline-flex items-center gap-1.5 text-sm", className)}
      >
        <CalendarOff className="size-3.5" aria-hidden />
        No due date in source
      </span>
    );
  }
  const nowDate = new Date(now);
  const f = formatDue(due, nowDate, timezone);
  const state = open ? deadlineState(due, nowDate, timezone) : "upcoming";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            "inline-flex items-center gap-1.5 text-sm outline-none",
            deadlineTone[state],
            className,
          )}
        >
          {state === "overdue" ? (
            <AlertTriangle className="size-3.5" aria-hidden />
          ) : (
            <Clock className="size-3.5" aria-hidden />
          )}
          <span>
            {f.label}
            {f.dateOnly ? <span className="text-muted-foreground"> · date only</span> : null}
          </span>
          <span className="text-muted-foreground">
            ({state === "overdue" && open ? `overdue, ${f.relative}` : f.relative})
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">
        {due.origin === "student_provided" ? (
          <p>You chose this date from an email; Google Classroom shows a different one.</p>
        ) : (
          <p>Source value: {f.sourceValue}</p>
        )}
        <p>Shown in {timezone}.</p>
        {f.dateOnly ? <p>The source gives no time, so none is shown.</p> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function CourseTag({ course }: { course: CourseSummary | undefined }) {
  if (!course) return null;
  return (
    <span className="text-muted-foreground inline-flex min-w-0 items-center gap-1.5 text-xs">
      <span
        className="size-2 shrink-0 rounded-full dark:brightness-150"
        style={{ backgroundColor: course.color }}
        aria-hidden
      />
      <span className="truncate">{course.name}</span>
    </span>
  );
}
