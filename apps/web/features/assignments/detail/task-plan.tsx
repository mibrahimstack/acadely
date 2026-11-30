"use client";

import type { PlanTask, Requirement } from "@acadely/shared-types";
import { Lightbulb } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

function formatEstimate(minutes: number): string {
  if (minutes < 60) return `~${minutes} min`;
  const h = minutes / 60;
  return `~${Number.isInteger(h) ? h : h.toFixed(1)} h`;
}

export function TaskPlan({
  tasks,
  requirements,
  onToggle,
}: {
  tasks: PlanTask[];
  requirements: Requirement[];
  onToggle: (taskId: string, done: boolean) => void;
}) {
  if (!tasks.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Task plan</CardTitle>
          <CardDescription>
            No plan yet. Acadely only plans work it can trace to verified requirements.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const reqText = new Map(requirements.map((r) => [r.id, r.text]));
  const titleOf = new Map(tasks.map((t) => [t.id, t.title]));
  const done = tasks.filter((t) => t.status === "done").length;
  const totalEstimate = tasks.reduce((sum, t) => sum + (t.estimateMinutes ?? 0), 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Task plan</CardTitle>
        <CardDescription>
          {done} of {tasks.length} done
          {totalEstimate
            ? ` · ${formatEstimate(totalEstimate)} in total (AI estimate, not a measurement)`
            : ""}
        </CardDescription>
        <Progress
          value={(done / tasks.length) * 100}
          className="mt-2 h-1.5"
          aria-label={`${done} of ${tasks.length} tasks done`}
        />
      </CardHeader>
      <CardContent>
        <ol className="space-y-2">
          {tasks.map((t, i) => {
            const isDone = t.status === "done";
            const blockedBy = t.dependsOn.filter(
              (d) => tasks.find((x) => x.id === d)?.status !== "done",
            );
            return (
              <li
                key={t.id}
                className={cn(
                  "flex gap-3 rounded-lg border p-3",
                  t.taskType === "suggestion" && "border-dashed",
                )}
              >
                <Checkbox
                  id={`task-${t.id}`}
                  checked={isDone}
                  onCheckedChange={(v) => onToggle(t.id, v === true)}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <label
                    htmlFor={`task-${t.id}`}
                    className={cn(
                      "block text-sm font-medium",
                      isDone && "text-muted-foreground line-through",
                    )}
                  >
                    <span className="text-muted-foreground mr-1.5 tabular-nums">{i + 1}.</span>
                    {t.title}
                  </label>
                  {t.description ? (
                    <p className="text-muted-foreground text-xs">{t.description}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {t.taskType === "suggestion" ? (
                      <Badge variant="outline" className="text-info border-info/30 text-[10px]">
                        <Lightbulb aria-hidden /> Optional suggestion, not from your instructor
                      </Badge>
                    ) : null}
                    {t.estimateMinutes ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {formatEstimate(t.estimateMinutes)} (estimate)
                      </Badge>
                    ) : null}
                    {!isDone && blockedBy.length ? (
                      <span className="text-muted-foreground text-xs">
                        After: {blockedBy.map((d) => titleOf.get(d)).join(", ")}
                      </span>
                    ) : null}
                  </div>
                  {t.requirementIds.length ? (
                    <p className="text-muted-foreground text-xs">
                      Covers:{" "}
                      {t.requirementIds
                        .map((r) => reqText.get(r))
                        .filter(Boolean)
                        .join("; ")}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
