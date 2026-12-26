"use client";

import type { Ambiguity, AssignmentDetail, CourseSummary } from "@acadely/shared-types";
import { CheckCheck, ExternalLink, ShieldAlert, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { RelativeTime } from "@/features/workspace/relative-time";
import { apiFetch, ApiRequestError } from "@/lib/client/api";
import { isOpen } from "@/lib/time/deadline";
import { CourseTag, DueLabel, SourceStatusBadge, StatusBadge, VerificationBadge } from "../badges";
import { AnalysisControl } from "./analysis-control";
import { AttachmentsPanel, ValidationPanel } from "./checks-panel";
import { ConflictsPanel } from "./conflicts-panel";
import { DrivePickResult } from "./drive-pick-result";
import { InstructionsPanel } from "./instructions-panel";
import { NoInstructionsNotice } from "./no-instructions-notice";
import { HistoryPanel, type HistoryEntry } from "./history-panel";
import { PlanControl } from "./plan-control";
import { TaskPlan } from "./task-plan";

const providerName = {
  google_classroom: "Google Classroom",
  gmail: "Gmail",
  manual: "Added manually",
} as const;

export function AssignmentDetailView({
  initial,
  course,
  basePath,
  now,
  timezone,
  demo,
  history,
}: {
  initial: AssignmentDetail;
  course: CourseSummary | undefined;
  basePath: string;
  now: string;
  timezone: string;
  /** In demo mode, changes stay in this browser tab and the UI says so. */
  demo: boolean;
  /** Source version history (real app). Adds a "Change history" tab when provided. */
  history?: HistoryEntry[];
}) {
  const router = useRouter();
  const [a, setA] = useState(initial);
  // Real app: server data refreshed (analysis finished, file added), so adopt it. Demo pages
  // rebuild `initial` on every render and keep their changes locally, so they're excluded.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (!demo && initial !== prevInitial) {
    setPrevInitial(initial);
    setA(initial);
  }
  const [reviewed, setReviewed] = useState(false);
  const [clarifying, setClarifying] = useState<Ambiguity | null>(null);
  const [clarification, setClarification] = useState("");
  const [clarifications, setClarifications] = useState<{ question: string; answer: string }[]>([]);
  const saved = (what: string) =>
    toast.success(what, { description: demo ? "Demo mode: this change isn’t saved." : undefined });

  const setTaskStatus = (id: string, status: "done" | "todo") =>
    setA((cur) => {
      const tasks = cur.tasks.map((t) => (t.id === id ? { ...t, status } : t));
      return {
        ...cur,
        tasks,
        taskProgress: {
          done: tasks.filter((t) => t.status === "done").length,
          total: tasks.length,
        },
      };
    });

  const toggleTask = (id: string, done: boolean) => {
    const status = done ? ("done" as const) : ("todo" as const);
    const before = a.tasks.find((t) => t.id === id)?.status === "done" ? "done" : "todo";
    setTaskStatus(id, status);
    if (demo) {
      saved(done ? "Task completed" : "Task reopened");
      return;
    }
    // Real app: saved on the server; the change is undone if saving fails. keepalive: a
    // tick followed at once by leaving or reloading the page must still be saved.
    apiFetch(`/api/tasks/${id}`, { method: "PATCH", body: { status }, keepalive: true }).catch(
      (err: unknown) => {
        setTaskStatus(id, before);
        toast.error("Couldn’t save the task", {
          description: err instanceof ApiRequestError ? err.message : undefined,
        });
      },
    );
  };

  const markResolved = (conflictId: string) =>
    setA((cur) => ({
      ...cur,
      conflicts: cur.conflicts.map((c) =>
        c.id === conflictId ? { ...c, status: "resolved" as const } : c,
      ),
    }));

  const resolveConflict = (conflictId: string, index: number) => {
    const chosen = a.conflicts.find((c) => c.id === conflictId)?.candidates[index];
    if (demo) {
      markResolved(conflictId);
      saved(`Using: ${chosen?.value ?? "selected value"}`);
      return;
    }
    // Real app (Phase 9): candidate 0 is Classroom's date, 1 the email's. The server applies
    // the choice; the page is refreshed so the deadline everywhere shows the chosen date.
    const choice = index === 0 ? "classroom" : "email";
    apiFetch(`/api/conflicts/${conflictId}/resolve`, { method: "POST", body: { choice } })
      .then(() => {
        markResolved(conflictId);
        toast.success(`Using: ${chosen?.value ?? "selected value"}`);
        router.refresh();
      })
      .catch((err: unknown) => {
        toast.error("Couldn’t save your choice", {
          description: err instanceof ApiRequestError ? err.message : undefined,
        });
        router.refresh();
      });
  };

  const submitClarification = () => {
    if (!clarifying || !clarification.trim()) return;
    setClarifications((xs) => [
      ...xs,
      { question: clarifying.question, answer: clarification.trim() },
    ]);
    setClarifying(null);
    setClarification("");
    saved("Clarification recorded as student-provided evidence");
  };

  const injection = a.analysis?.injectionWarning;
  const requirements = a.analysis?.requirements ?? [];

  return (
    <div className="settle space-y-6">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={`${basePath}/assignments`}>Assignments</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage className="max-w-64 truncate">{a.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="space-y-3">
        <CourseTag course={course} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <h1 className="text-3xl font-bold tracking-tight text-balance">{a.title}</h1>
          <div className="flex shrink-0 gap-2">
            {a.source.url ? (
              <Button asChild variant="outline" size="sm">
                <a href={a.source.url} target="_blank" rel="noreferrer">
                  Open in {providerName[a.source.provider]} <ExternalLink />
                </a>
              </Button>
            ) : null}
            {/* Review marks aren't stored yet (Phase 5), so the real app doesn't offer one. */}
            {demo ? (
              <Button
                size="sm"
                variant={reviewed ? "secondary" : "default"}
                onClick={() => {
                  setReviewed((r) => !r);
                  saved(reviewed ? "Review mark removed" : "Marked as reviewed by you");
                }}
                aria-pressed={reviewed}
              >
                <CheckCheck /> {reviewed ? "Reviewed" : "Mark reviewed"}
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={a.status} />
          <VerificationBadge status={a.verificationStatus} />
          <SourceStatusBadge status={a.sourceStatus} />
          {a.maxPoints !== null ? (
            <span className="text-muted-foreground text-sm">· {a.maxPoints} points</span>
          ) : null}
        </div>
        {!demo ? (
          <AnalysisControl
            assignmentId={a.id}
            initialRun={a.analysisRun ?? null}
            hasAnalysis={a.analysis !== null}
            stale={a.analysis?.stale ?? false}
          />
        ) : null}
        <DueLabel
          due={a.due}
          now={now}
          timezone={timezone}
          open={isOpen(a.status) && a.sourceStatus === "available"}
        />
        <p className="text-muted-foreground text-xs">
          Source: {providerName[a.source.provider]} · version {a.source.version} · updated by the
          source <RelativeTime iso={a.source.providerUpdatedAt} now={now} /> · retrieved{" "}
          <RelativeTime iso={a.source.retrievedAt} now={now} />
        </p>
      </header>

      {a.sourceStatus === "unavailable" ? (
        <Alert>
          <Unlink />
          <AlertTitle>No longer in Google Classroom</AlertTitle>
          <AlertDescription>
            This coursework was removed or hidden. Acadely shows the last version it retrieved and
            won’t send reminders for it.
          </AlertDescription>
        </Alert>
      ) : null}

      {injection ? (
        <Alert className="border-warning/40">
          <ShieldAlert className="text-warning" />
          <AlertTitle>Instructions aimed at AI were found and ignored</AlertTitle>
          <AlertDescription>{injection}</AlertDescription>
        </Alert>
      ) : null}

      {!demo ? <DrivePickResult /> : null}

      <ConflictsPanel conflicts={a.conflicts} onResolve={resolveConflict} />

      <Tabs defaultValue="instructions" className="gap-4">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="instructions">Instructions</TabsTrigger>
          <TabsTrigger value="plan">
            Task plan{a.tasks.length ? ` (${a.taskProgress.done}/${a.taskProgress.total})` : ""}
          </TabsTrigger>
          <TabsTrigger value="checks">Checks &amp; files</TabsTrigger>
          {history ? (
            <TabsTrigger value="history">
              Change history{history.length > 1 ? ` (${history.length - 1})` : ""}
            </TabsTrigger>
          ) : null}
        </TabsList>
        <TabsContent value="instructions" className="space-y-4">
          {!demo ? <NoInstructionsNotice assignment={a} /> : null}
          <InstructionsPanel
            description={a.originalDescription}
            analysis={a.analysis}
            onClarify={demo ? setClarifying : undefined}
          />
          {clarifications.length ? (
            <Alert>
              <CheckCheck />
              <AlertTitle>Your clarifications</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {clarifications.map((c, i) => (
                    <li key={i}>
                      <span className="text-foreground">{c.answer}</span>
                      <span className="text-muted-foreground"> (for: {c.question})</span>
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
        </TabsContent>
        <TabsContent value="plan" className="space-y-4">
          {!demo ? (
            <PlanControl
              assignmentId={a.id}
              initialRun={a.planRun ?? null}
              hasPlan={a.tasks.length > 0}
              hasAnalysis={requirements.length > 0}
              stale={a.planStale ?? false}
            />
          ) : null}
          <TaskPlan tasks={a.tasks} requirements={requirements} onToggle={toggleTask} />
        </TabsContent>
        <TabsContent value="checks" className="grid gap-6 lg:grid-cols-2">
          <ValidationPanel checks={a.analysis?.validation ?? []} />
          <AttachmentsPanel
            attachments={a.attachments}
            uploadFor={demo ? undefined : a.id}
            fromDrive={a.canPickFromDrive ?? false}
          />
        </TabsContent>
        {history ? (
          <TabsContent value="history">
            <HistoryPanel history={history} now={now} />
          </TabsContent>
        ) : null}
      </Tabs>

      <Dialog open={clarifying !== null} onOpenChange={(o) => !o && setClarifying(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a clarification</DialogTitle>
            <DialogDescription>{clarifying?.question}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="clarification">Your answer</Label>
            <Textarea
              id="clarification"
              value={clarification}
              onChange={(e) => setClarification(e.target.value)}
              placeholder="e.g. The instructor confirmed APA 7th edition in class."
              maxLength={1000}
            />
            <p className="text-muted-foreground text-xs">
              Stored as evidence you provided, clearly labeled as coming from you rather than the
              instructor.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClarifying(null)}>
              Cancel
            </Button>
            <Button onClick={submitClarification} disabled={!clarification.trim()}>
              Save clarification
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
