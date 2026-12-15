import { createHash } from "node:crypto";
import type { ParseResponse } from "@acadely/ai-client";
import {
  countAssignmentDocuments,
  deleteDocument,
  findDocumentByDriveId,
  findDuplicateDocument,
  insertDocument,
  MAX_DOCUMENTS_PER_ASSIGNMENT,
  recordAudit,
  type AssignmentDoc,
  type DocumentDoc,
} from "@acadely/database";
import type { Db } from "mongodb";
import { cleanFileName } from "./file-name";

/** Largest file Acadely reads, uploaded or picked from Drive. */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export type StoreDocumentResult =
  | { status: "added" | "updated"; doc: DocumentDoc }
  | { status: "duplicate" }
  | { status: "limit" }
  | { status: "unreadable"; reason: string | null };

/**
 * Reads a file the student shared and stores its text, never the file. One path for uploads and
 * Drive picks, so both get the same type detection, limits and audit entry. A Drive file picked
 * again replaces its earlier copy. Throws when `parse` does (the AI engine can't be reached).
 */
export async function storeDocument(args: {
  db: Db;
  assignment: AssignmentDoc;
  fileName: string;
  bytes: Uint8Array;
  parse: (bytes: Uint8Array) => Promise<ParseResponse>;
  /** Set when the file was picked from Google Drive. */
  driveFileId?: string;
}): Promise<StoreDocumentResult> {
  const { db, assignment, bytes, driveFileId } = args;
  const userId = assignment.userId;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (await findDuplicateDocument(db, userId, assignment._id, sha256))
    return { status: "duplicate" };
  const previous = driveFileId
    ? await findDocumentByDriveId(db, userId, assignment._id, driveFileId)
    : null;
  if (
    !previous &&
    (await countAssignmentDocuments(db, userId, assignment._id)) >= MAX_DOCUMENTS_PER_ASSIGNMENT
  )
    return { status: "limit" };

  const parsed = await args.parse(bytes);
  if (parsed.status !== "processed") return { status: "unreadable", reason: parsed.reason ?? null };

  const doc = await insertDocument(db, {
    userId,
    assignmentId: assignment._id,
    courseId: assignment.courseId,
    origin: driveFileId ? "drive" : "upload",
    ...(driveFileId ? { driveFileId } : {}),
    fileName: cleanFileName(args.fileName),
    fileType: parsed.kind,
    sizeBytes: bytes.byteLength,
    sha256,
    extractedText: parsed.text,
    pages: parsed.pages.map((p) => ({
      page: p.page,
      charStart: p.char_start,
      charEnd: p.char_end,
    })),
    truncated: parsed.truncated,
    processingStatus: "processed",
    processingError: null,
  });
  if (previous) await deleteDocument(db, userId, previous._id);
  await recordAudit(db, {
    userId,
    action: driveFileId ? "document.picked_from_drive" : "document.uploaded",
    actor: "student",
    relatedEntityId: assignment._id,
    metadata: { fileType: parsed.kind, sizeBytes: bytes.byteLength, pages: parsed.pages.length },
  });
  return { status: previous ? "updated" : "added", doc };
}
