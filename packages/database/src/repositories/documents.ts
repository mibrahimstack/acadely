import { ObjectId, type Db } from "mongodb";
import type { DocumentDoc } from "../types";

const documents = (db: Db) => db.collection<DocumentDoc>("documents");

/** Per-assignment cap, so one assignment can't fill the database or the model's context. */
export const MAX_DOCUMENTS_PER_ASSIGNMENT = 10;

export type NewDocument = Omit<DocumentDoc, "_id" | "createdAt">;

export async function insertDocument(
  db: Db,
  doc: NewDocument,
  now = new Date(),
): Promise<DocumentDoc> {
  const full: DocumentDoc = { _id: new ObjectId(), ...doc, createdAt: now };
  await documents(db).insertOne(full);
  return full;
}

/** Document list without the (large) extracted text. */
export function listAssignmentDocuments(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<Omit<DocumentDoc, "extractedText">[]> {
  return documents(db)
    .find({ userId, assignmentId }, { projection: { extractedText: 0 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
}

/** Processed documents with their text, for analysis. */
export function listProcessedDocumentsWithText(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<DocumentDoc[]> {
  return documents(db)
    .find({ userId, assignmentId, processingStatus: "processed" })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
}

export function countAssignmentDocuments(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<number> {
  return documents(db).countDocuments({ userId, assignmentId });
}

/** The same file (by hash) already shared for this assignment. */
export function findDuplicateDocument(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
  sha256: string,
): Promise<Omit<DocumentDoc, "extractedText"> | null> {
  return documents(db).findOne(
    { userId, assignmentId, sha256 },
    { projection: { extractedText: 0 } },
  );
}

/** The copy stored when this Drive file was last picked for this assignment. */
export function findDocumentByDriveId(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
  driveFileId: string,
): Promise<Omit<DocumentDoc, "extractedText"> | null> {
  return documents(db).findOne(
    { userId, assignmentId, driveFileId },
    { projection: { extractedText: 0 } },
  );
}

export async function deleteDocument(
  db: Db,
  userId: ObjectId,
  documentId: ObjectId,
): Promise<boolean> {
  const res = await documents(db).deleteOne({ _id: documentId, userId });
  return res.deletedCount === 1;
}
