import type { AssignmentSummary, CourseSummary } from "@acadely/shared-types";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { isOpen } from "@/lib/time/deadline";
import { CourseTag, DueLabel, SourceStatusBadge, StatusBadge, VerificationBadge } from "./badges";

export function AssignmentCard({
  a,
  course,
  basePath,
  now,
  timezone,
}: {
  a: AssignmentSummary;
  course: CourseSummary | undefined;
  basePath: string;
  now: string;
  timezone: string;
}) {
  const { done, total } = a.taskProgress;
  return (
    <Card className="hover:border-primary/40 relative gap-3 p-4 transition-colors focus-within:ring-ring/50 focus-within:ring-[3px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <CourseTag course={course} />
          <h3 className="font-medium leading-snug">
            {/* Stretched link: the whole card is clickable, badges stay focusable above it. */}
            <Link
              href={`${basePath}/assignments/${a.id}`}
              className="outline-none after:absolute after:inset-0"
            >
              {a.title}
            </Link>
          </h3>
        </div>
        <StatusBadge status={a.status} />
      </div>
      <DueLabel
        due={a.due}
        now={now}
        timezone={timezone}
        open={isOpen(a.status) && a.sourceStatus === "available"}
      />
      <div className="relative z-10 flex flex-wrap items-center gap-2">
        <VerificationBadge status={a.verificationStatus} />
        <SourceStatusBadge status={a.sourceStatus} />
      </div>
      {total > 0 ? (
        <div className="flex items-center gap-3">
          <Progress
            value={(done / total) * 100}
            className="h-1.5"
            aria-label={`${done} of ${total} tasks done`}
          />
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {done}/{total} tasks
          </span>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">No task plan yet</p>
      )}
    </Card>
  );
}
