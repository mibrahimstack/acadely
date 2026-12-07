"use client";

import type { AnalysisRun } from "@acadely/shared-types";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiRequestError } from "@/lib/client/api";

const POLL_MS = 3_000;

const isActive = (run: AnalysisRun | null | undefined) =>
  run?.status === "queued" || run?.status === "running";

/**
 * Starts an analysis and follows it until it finishes, then reloads the page data so the
 * stored result appears. Analyses run on the student's own computer, so the UI says that
 * they can take a few minutes.
 */
export function AnalysisControl({
  assignmentId,
  initialRun,
  hasAnalysis,
  stale,
}: {
  assignmentId: string;
  initialRun: AnalysisRun | null;
  hasAnalysis: boolean;
  /** The stored analysis describes an older version of the assignment. */
  stale: boolean;
}) {
  const router = useRouter();
  const path = `/api/assignments/${assignmentId}/analysis`;
  const status = useQuery({
    queryKey: ["analysis", assignmentId],
    queryFn: () => apiFetch<{ run: AnalysisRun | null }>(path).then((r) => r.run),
    initialData: initialRun,
    refetchInterval: (q) => (isActive(q.state.data) ? POLL_MS : false),
  });
  const run = status.data;

  // When a run we watched finishes, reload server data to show the stored result.
  const watched = useRef(isActive(initialRun) ? initialRun?.id : null);
  useEffect(() => {
    if (!run || isActive(run) || watched.current !== run.id) return;
    watched.current = null;
    if (run.status === "completed") toast.success("Analysis finished");
    router.refresh();
  }, [run, router]);

  const start = useMutation({
    mutationFn: () =>
      apiFetch<{ run: AnalysisRun }>(`/api/assignments/${assignmentId}/analyze`, {
        method: "POST",
      }),
    onSuccess: ({ run: queued }) => {
      watched.current = queued.id;
      status.refetch();
    },
    onError: (err) =>
      toast.error("Couldn’t start the analysis", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      }),
  });

  const active = isActive(run);
  const label = active ? "Analyzing…" : hasAnalysis ? "Analyze again" : "Analyze";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        size="sm"
        variant={hasAnalysis && !stale ? "outline" : "default"}
        onClick={() => start.mutate()}
        disabled={active || start.isPending}
      >
        {active ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {label}
      </Button>
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {run?.status === "queued" ? (
          run.problem ? (
            <span className="text-warning">Waiting to retry: {run.problem}</span>
          ) : (
            "Queued. Waiting for the worker…"
          )
        ) : run?.status === "running" ? (
          "Reading the instructions with the local AI model. This can take a few minutes."
        ) : run?.status === "failed" ? (
          <span className="text-destructive inline-flex items-center gap-1">
            <AlertTriangle className="size-3.5" aria-hidden />
            {run.problem ?? "The analysis failed."}
          </span>
        ) : stale ? (
          <span className="text-warning">
            The assignment or your shared files changed since the last analysis. Analyze again to
            update it.
          </span>
        ) : null}
      </p>
    </div>
  );
}
