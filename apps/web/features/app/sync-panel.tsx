"use client";

import { errorGuidance, type GoogleErrorCategory } from "@acadely/google/errors";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { relativeTimeLabel } from "@/features/workspace/relative-time";
import { apiFetch, ApiRequestError } from "@/lib/client/api";

export interface SyncRun {
  status: "running" | "succeeded" | "partial" | "failed";
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  /** "courses" for Phase 3 runs; "classroom" when coursework was synced too. */
  scope: "courses" | "classroom";
  counts: Record<string, number> | null;
  errorCategory: string | null;
  coursesFailed: number;
}

const POLL_MS = 2_000;
/** Stop polling if the worker hasn't picked the job up by then (e.g. worker not running). */
const GIVE_UP_MS = 60_000;

export function SyncPanel({
  initial,
  canSync,
  now,
}: {
  initial: SyncRun | null;
  canSync: boolean;
  /** Server request time (ISO), so relative times render the same on server and client. */
  now: string;
}) {
  const router = useRouter();
  // Render must stay pure, so "when did we start waiting" comes from data, not the clock.
  const [waitingSince, setWaitingSince] = useState<number | null>(
    initial?.status === "running" ? Date.parse(initial.startedAt) : null,
  );
  const [timedOut, setTimedOut] = useState(false);
  const lastSeen = useRef(initial?.startedAt ?? null);

  // Give up polling after GIVE_UP_MS (e.g. the worker isn't running) and say so.
  useEffect(() => {
    if (waitingSince === null) return;
    const remaining = Math.max(0, GIVE_UP_MS - (Date.now() - waitingSince));
    const timer = setTimeout(() => setTimedOut(true), remaining);
    return () => clearTimeout(timer);
  }, [waitingSince]);

  const status = useQuery({
    queryKey: ["course-sync"],
    queryFn: () => apiFetch<{ run: SyncRun | null }>("/api/courses/sync").then((r) => r.run),
    initialData: initial,
    refetchInterval: waitingSince ? POLL_MS : false,
  });
  const run = status.data;

  // A newer run that has finished → reload server data (course list, counts).
  useEffect(() => {
    if (!run || !waitingSince) return;
    const isNew =
      run.startedAt !== lastSeen.current && Date.parse(run.startedAt) >= waitingSince - 5_000;
    if (run.status !== "running" && (isNew || run.startedAt === lastSeen.current)) {
      setWaitingSince(null);
      lastSeen.current = run.startedAt;
      router.refresh();
    }
  }, [run, waitingSince, router]);

  const start = useMutation({
    mutationFn: () => apiFetch("/api/courses/sync", { method: "POST" }),
    onSuccess: () => {
      setTimedOut(false);
      setWaitingSince(Date.now());
    },
    onError: (err) =>
      toast.error("Couldn’t start a sync", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      }),
  });

  const syncing = waitingSince !== null && !timedOut;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        onClick={() => start.mutate()}
        disabled={!canSync || syncing || start.isPending}
        variant="outline"
      >
        {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
        {syncing ? "Syncing…" : "Sync now"}
      </Button>
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {timedOut ? (
          <span className="text-warning">
            Still queued after a minute. Is the worker running? (npm run dev:worker)
          </span>
        ) : syncing ? (
          "Syncing courses and assignments from Google Classroom…"
        ) : run ? (
          <LastRun run={run} now={now} />
        ) : (
          "Not synced yet."
        )}
      </p>
    </div>
  );
}

function LastRun({ run, now }: { run: SyncRun; now: string }) {
  const when = relativeTimeLabel(run.finishedAt ?? run.startedAt, now);
  if ((run.status === "succeeded" || run.status === "partial") && run.counts) {
    const c = (k: string) => run.counts?.[k] ?? 0;
    const parts = [`${c("courses")} course${c("courses") === 1 ? "" : "s"}`];
    if (run.scope === "classroom") {
      const changes = [
        c("assignmentsCreated") && `${c("assignmentsCreated")} new`,
        c("assignmentsUpdated") && `${c("assignmentsUpdated")} updated`,
        c("deadlineChanges") &&
          `${c("deadlineChanges")} deadline change${c("deadlineChanges") === 1 ? "" : "s"}`,
      ].filter(Boolean);
      parts.push(changes.length ? `assignments: ${changes.join(", ")}` : "no assignment changes");
    }
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <CheckCircle2 className="text-success size-4" aria-hidden />
        Synced {when}: {parts.join("; ")}
        {run.status === "partial" ? (
          <span className="text-warning">
            ({run.coursesFailed} course{run.coursesFailed === 1 ? "" : "s"} couldn’t be read)
          </span>
        ) : null}
      </span>
    );
  }
  if (run.status === "failed") {
    const g =
      run.errorCategory && run.errorCategory in errorGuidance
        ? errorGuidance[run.errorCategory as GoogleErrorCategory]
        : null;
    return (
      <span className="text-destructive inline-flex items-center gap-1.5">
        <XCircle className="size-4" aria-hidden />
        Last sync failed {when}: {g ? `${g.title}. ${g.action}` : "an unexpected error occurred."}
      </span>
    );
  }
  return <span>Sync in progress…</span>;
}
