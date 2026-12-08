import type {
  AgentExecutionDoc,
  AgentTaskDoc,
  ApprovalRequestDoc,
  AssignmentAnalysisDoc,
  AssignmentDoc,
  AuditLogDoc,
  StoredAnalysis,
} from "@acadely/database";
import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import {
  activityEntries,
  analysisView,
  planIsStale,
  planRunView,
  planTaskView,
  readableUploadIds,
} from "./assignment-views";

const version = new ObjectId();
const upload = new ObjectId();

function stored(sources: AssignmentAnalysisDoc["sources"]): StoredAnalysis {
  const run = {
    _id: new ObjectId(),
    sourceVersionId: version,
    sourceVersion: 1,
    model: "granite4.2:3b",
    createdAt: new Date("2026-12-07T18:00:00Z"),
    finishedAt: new Date("2026-12-07T18:02:00Z"),
    rejectedCount: 0,
    sources,
    missingFields: [],
    ambiguities: [],
    validation: [],
    injectionFindings: [],
  } as unknown as AssignmentAnalysisDoc;
  return { run, requirements: [], evidence: new Map() } as unknown as StoredAnalysis;
}

const description = {
  sourceId: "description",
  sourceType: "coursework_description" as const,
  label: "Classroom description",
  contentHash: "h",
  chars: 10,
};
const uploaded = {
  sourceId: upload.toHexString(),
  sourceType: "attachment" as const,
  label: "notes.txt",
  contentHash: "h2",
  chars: 20,
};
const assignment = { currentSourceVersionId: version } as AssignmentDoc;

describe("analysisView staleness", () => {
  it("is current when the assignment and the shared files are unchanged", () => {
    const view = analysisView(stored([description, uploaded]), assignment, [upload.toHexString()]);
    expect(view.stale).toBe(false);
  });

  it("is stale when a file it read was removed (its requirements would still show)", () => {
    expect(analysisView(stored([description, uploaded]), assignment, []).stale).toBe(true);
  });

  it("is stale when a file was added after it ran", () => {
    expect(analysisView(stored([description]), assignment, [upload.toHexString()]).stale).toBe(
      true,
    );
  });

  it("is stale when the assignment has a newer version", () => {
    const changed = { currentSourceVersionId: new ObjectId() } as AssignmentDoc;
    expect(analysisView(stored([description]), changed, []).stale).toBe(true);
  });

  it("only compares files when the current list is known", () => {
    expect(analysisView(stored([description, uploaded]), assignment).stale).toBe(false);
  });
});

describe("readableUploadIds", () => {
  it("lists only files the analysis can read", () => {
    const failed = new ObjectId();
    expect(
      readableUploadIds([
        { _id: upload, processingStatus: "processed" },
        { _id: failed, processingStatus: "failed" },
      ]),
    ).toEqual([upload.toHexString()]);
  });
});

const analysisA = new ObjectId();
const req1 = new ObjectId();

function task(over: Partial<AgentTaskDoc> = {}): AgentTaskDoc {
  return {
    _id: new ObjectId(),
    userId: new ObjectId(),
    assignmentId: new ObjectId(),
    executionId: new ObjectId(),
    analysisId: analysisA,
    planVersion: 1,
    order: 0,
    title: "Write the report",
    requirementIds: [req1],
    dependsOn: [],
    taskType: "required",
    origin: "model",
    generatedBy: "agent",
    status: "todo",
    createdAt: new Date(),
    updatedAt: new Date(),
    completedAt: null,
    ...over,
  } as AgentTaskDoc;
}

describe("planTaskView", () => {
  it("maps ids to strings and never shows a time estimate", () => {
    const first = task();
    const second = task({ dependsOn: [first._id], status: "done" });
    const view = planTaskView(second);
    expect(view).toMatchObject({
      status: "done",
      taskType: "required",
      dependsOn: [first._id.toHexString()],
      requirementIds: [req1.toHexString()],
      estimateMinutes: null,
    });
  });
});

describe("planIsStale", () => {
  const plan = (tasks: AgentTaskDoc[]) => ({ tasks, execution: null, approval: null });
  it("is current when built from the latest analysis", () => {
    expect(planIsStale(plan([task()]), analysisA.toHexString())).toBe(false);
  });
  it("is stale when a newer analysis exists", () => {
    expect(planIsStale(plan([task()]), new ObjectId().toHexString())).toBe(true);
  });
  it("an empty plan is never stale", () => {
    expect(planIsStale(plan([]), new ObjectId().toHexString())).toBe(false);
  });
});

describe("planRunView", () => {
  const execution = {
    _id: new ObjectId(),
    executionStatus: "interrupted",
    outcome: null,
    errorCategory: null,
    steps: [{ node: "propose", summary: "The model proposed 3 tasks.", ms: 1200 }],
    notes: [],
    model: "granite4.2:3b",
    startedAt: new Date("2026-12-09T10:00:00Z"),
    completedAt: null,
  } as unknown as AgentExecutionDoc;

  it("is null without a run", () => {
    expect(planRunView(null, null)).toBeNull();
  });

  it("includes the pending approval's preview", () => {
    const approval = {
      _id: new ObjectId(),
      status: "pending",
      payloadPreview: { message: "Replace?", done: 2, total: 4, newTasks: 5 },
    } as unknown as ApprovalRequestDoc;
    const view = planRunView(execution, approval);
    expect(view?.status).toBe("interrupted");
    expect(view?.approval).toMatchObject({ status: "pending", done: 2, total: 4, newTasks: 5 });
    expect(view?.steps).toHaveLength(1);
  });

  it("explains failures in plain language, with a fallback for unknown categories", () => {
    const failed = { ...execution, executionStatus: "failed" as const };
    expect(
      planRunView({ ...failed, errorCategory: "no_verified_requirements" }, null)?.problem,
    ).toMatch(/no verified requirements/);
    expect(planRunView({ ...failed, errorCategory: "weird" }, null)?.problem).toBe(
      "Planning failed (weird).",
    );
  });
});

describe("activityEntries for planning", () => {
  const assignmentId = new ObjectId();
  const entry = (action: string, metadata: Record<string, unknown> = {}) =>
    ({
      _id: new ObjectId(),
      userId: new ObjectId(),
      action,
      actor: "agent",
      relatedEntityId: assignmentId,
      metadata,
      timestamp: new Date("2026-12-09T10:00:00Z"),
    }) as unknown as AuditLogDoc;
  const titles = new Map([[assignmentId.toHexString(), "Essay"]]);
  const run = (e: AuditLogDoc) =>
    activityEntries([e], titles, new Date("2026-12-09T11:00:00Z"), "UTC")[0];

  it("describes created, replaced, kept and failed plans", () => {
    expect(run(entry("plan.created", { tasks: 4 }))?.description).toBe(
      "Created the task plan for Essay: 4 tasks from verified requirements.",
    );
    expect(run(entry("plan.replaced", { tasks: 1 }))?.description).toMatch(/^Replaced .*1 task /);
    expect(run(entry("plan.kept"))?.description).toBe("Kept your current task plan for Essay.");
    expect(run(entry("plan.failed"))?.status).toBe("failed");
  });

  it("marks an approval request as pending and links the assignment", () => {
    const e = run(entry("plan.approval_requested"));
    expect(e?.status).toBe("pending");
    expect(e?.relatedAssignmentId).toBe(assignmentId.toHexString());
  });
});
