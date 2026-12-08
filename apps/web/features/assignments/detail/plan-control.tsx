"use client";

import type { PlanRun } from "@acadely/shared-types";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ListChecks, Loader2, ShieldQuestion } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiRequestError } from "@/lib/client/api";

const POLL_MS = 3_000;

const isActive = (run: PlanRun | null | undefined) =>
  run?.status === "queued" || run?.status === "running";

const STEP_LABEL: Record<string, string> = {
  propose: "Draft",
  validate: "Check",
  approval: "Approval",
};

/**
 * Starts a planning run and follows it: status, the agent's step log, and the approval card
 * when a new plan would replace one that holds the student's progress. When a run we watched
 * finishes, the page data is reloaded so the stored tasks appear.
 */
export function PlanControl({
  assignmentId,
  initialRun,
  hasPlan,
  hasAnalysis,
  stale,
}: {
  assignmentId: string;
  initialRun: PlanRun | null;
  hasPlan: boolean;
  /** A completed analysis with verified requirements exists (plans are built only from it). */
  hasAnalysis: boolean;
  /** The plan was built from an older analysis than the latest one. */
  stale: boolean;
}) {
  const router = useRouter();
  const path = `/api/assignments/${assignmentId}/plan`;
  const status = useQuery({
    queryKey: ["plan", assignmentId],
    queryFn: () => apiFetch<{ run: PlanRun | null }>(path).then((r) => r.run),
    initialData: initialRun,
    refetchInterval: (q) => (isActive(q.state.data) ? POLL_MS : false),
  });
  const run = status.data;

  // When a run we watched stops (finished, failed or paused for approval), reload server data.
  const watched = useRef(isActive(initialRun) ? initialRun?.id : null);
  useEffect(() => {
    if (!run || isActive(run) || watched.current !== run.id) return;
    watched.current = null;
    if (run.status === "succeeded") {
      toast.success(run.outcome === "kept_existing" ? "Kept your current plan" : "Task plan ready");
    } else if (run.status === "interrupted") {
      toast.info("The new plan needs your approval");
    }
    router.refresh();
  }, [run, router]);

  const follow = (id: string) => {
    watched.current = id;
    void status.refetch();
  };

  const start = useMutation({
    mutationFn: () => apiFetch<{ run: PlanRun }>(path, { method: "POST" }),
    onSuccess: ({ run: queued }) => follow(queued.id),
    onError: (err) =>
      toast.error("Couldn’t start planning", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      }),
  });

  const decide = useMutation({
    mutationFn: (decision: "approved" | "rejected") =>
      apiFetch(`/api/approvals/${run?.approval?.id ?? ""}`, {
        method: "POST",
        body: { decision },
      }),
    onSuccess: () => {
      if (run) follow(run.id);
    },
    onError: (err) =>
      toast.error("Couldn’t send your answer", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      }),
  });

  const active = isActive(run);
  const pending = run?.status === "interrupted" && run.approval?.status === "pending";
  const label = active ? "Planning…" : hasPlan ? "Plan again" : "Create plan";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant={hasPlan && !stale ? "outline" : "default"}
          onClick={() => start.mutate()}
          disabled={!hasAnalysis || active || pending || start.isPending}
        >
          {active ? <Loader2 className="animate-spin" /> : <ListChecks />}
          {label}
        </Button>
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {!hasAnalysis ? (
            "Analyze the assignment first. Plans are built only from verified requirements."
          ) : run?.status === "queued" ? (
            run.problem ? (
              <span className="text-warning">Waiting to retry: {run.problem}</span>
            ) : (
              "Queued. Waiting for the worker…"
            )
          ) : run?.status === "running" ? (
            "Planning with the local AI model. This can take a few minutes."
          ) : run?.status === "failed" ? (
            <span className="text-destructive inline-flex items-center gap-1">
              <AlertTriangle className="size-3.5" aria-hidden />
              {run.problem ?? "Planning failed."}
            </span>
          ) : stale ? (
            <span className="text-warning">
              This plan was built from an earlier analysis. Plan again to update it.
            </span>
          ) : null}
        </p>
      </div>

      {pending && run.approval ? (
        <Alert className="border-warning/40">
          <ShieldQuestion className="text-warning" />
          <AlertTitle>Replace your current plan?</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{run.approval.message}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => decide.mutate("approved")}
                disabled={decide.isPending}
              >
                Replace with new plan ({run.approval.newTasks} tasks)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => decide.mutate("rejected")}
                disabled={decide.isPending}
              >
                Keep current plan
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {run && run.steps.length > 0 && !active ? (
        <details className="text-muted-foreground text-xs">
          <summary className="cursor-pointer select-none">
            How this plan was made{run.model ? ` (${run.model})` : ""}
          </summary>
          <ol className="mt-2 space-y-1 pl-1">
            {run.steps.map((s, i) => (
              <li key={i}>
                <span className="text-foreground font-medium">{STEP_LABEL[s.node] ?? s.node}:</span>{" "}
                {s.summary}
              </li>
            ))}
            {run.notes.map((n, i) => (
              <li key={`n${i}`} className="text-warning">
                {n}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
