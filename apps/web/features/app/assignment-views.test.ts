import type { AssignmentAnalysisDoc, AssignmentDoc, StoredAnalysis } from "@acadely/database";
import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { analysisView, readableUploadIds } from "./assignment-views";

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
