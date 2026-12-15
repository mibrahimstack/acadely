import { AiEngineError, type ParseResponse } from "@acadely/ai-client";
import {
  consumeOAuthState,
  getAssignment,
  saveOAuthState,
  type AssignmentDoc,
} from "@acadely/database";
import {
  DriveFileTooLargeError,
  GoogleApiError,
  isDriveFileId,
  parsePickedFileIds,
  type DriveFile,
} from "@acadely/google";
import { decrypt, encrypt, randomToken, type Keyring } from "@acadely/security";
import type { Db, ObjectId } from "mongodb";
import type { DrivePickOutcome } from "../drive-pick-outcome";
import type { GoogleAuthDeps } from "./auth-service";
import { MAX_DOCUMENT_BYTES, storeDocument } from "./store-document";

/**
 * Adding an assignment's Drive attachments (docs/google-integration.md §2.3), free of Next.js
 * request APIs so it can be tested with Google calls injected.
 *
 * The access token covers only the picked files, is used inside this one request, and is never
 * stored, logged or sent to the browser. It isn't revoked afterwards: revoking any token at
 * Google would remove the student's whole Classroom connection.
 */

/** One request downloads and reads every picked file, so the number is bounded. */
export const MAX_PICKED_FILES = 10;

type DrivePickGoogle = Pick<GoogleAuthDeps, "createPkcePair" | "drivePickerUrl" | "exchangeCode">;

export interface DriveReader {
  getFile(id: string): Promise<DriveFile>;
  download(file: DriveFile, maxBytes: number): Promise<Uint8Array>;
}

/** Drive ids of the files the teacher attached in Classroom. */
export function driveAttachmentIds(a: Pick<AssignmentDoc, "materials">): string[] {
  return [
    ...new Set(
      a.materials.flatMap((m) => (m.kind === "drive" && m.id && isDriveFileId(m.id) ? [m.id] : [])),
    ),
  ];
}

export async function startDrivePick(args: {
  db: Db;
  keyring: Keyring;
  google: DrivePickGoogle;
  userId: ObjectId;
  assignment: AssignmentDoc;
  loginHint?: string;
}): Promise<{ url: string; browserBinding: string }> {
  const state = randomToken();
  const browserBinding = randomToken();
  const pkce = await args.google.createPkcePair();
  await saveOAuthState(args.db, {
    state,
    nonce: "", // no ID token in this flow (drive.file can't be combined with openid)
    browserBinding,
    codeVerifierEnc: encrypt(pkce.verifier, args.keyring),
    purpose: "pick_drive",
    userId: args.userId,
    returnTo: `/app/assignments/${args.assignment._id.toHexString()}`,
    assignmentId: args.assignment._id,
  });
  const url = args.google.drivePickerUrl({
    state,
    codeChallenge: pkce.challenge,
    fileIds: driveAttachmentIds(args.assignment),
    ...(args.loginHint ? { loginHint: args.loginHint } : {}),
  });
  return { url, browserBinding };
}

export type DrivePickResult =
  | { ok: true; assignmentId: ObjectId; outcome: DrivePickOutcome; changed: boolean }
  /** The request can't be tied to this student and assignment: nothing was read. */
  | { ok: false };

export async function completeDrivePick(args: {
  db: Db;
  keyring: Keyring;
  google: DrivePickGoogle;
  drive: (accessToken: string) => DriveReader;
  parse: (bytes: Uint8Array) => Promise<ParseResponse>;
  query: { code: string | null; state: string | null; error: string | null; picked: string | null };
  browserBinding: string | undefined;
  /** The student signed in now; must be the one who started. */
  userId: ObjectId | null;
}): Promise<DrivePickResult> {
  const { db, query, userId } = args;
  const saved = query.state ? await consumeOAuthState(db, query.state, args.browserBinding) : null;
  if (saved?.purpose !== "pick_drive" || !saved.assignmentId) return { ok: false };
  if (!userId || !saved.userId?.equals(userId)) return { ok: false };
  const assignment = await getAssignment(db, userId, saved.assignmentId);
  if (!assignment) return { ok: false };
  const done = (outcome: DrivePickOutcome): DrivePickResult => ({
    ok: true,
    assignmentId: assignment._id,
    outcome,
    changed: (outcome.added ?? 0) > 0,
  });

  if (query.error)
    return done({ error: query.error === "access_denied" ? "cancelled" : "google_error" });
  const ids = parsePickedFileIds(query.picked);
  if (!query.code || !ids.length) return done({ error: "nothing_picked" });

  let accessToken: string;
  try {
    const verifier = decrypt(saved.codeVerifierEnc, args.keyring);
    accessToken = (await args.google.exchangeCode(query.code, verifier)).accessToken;
  } catch (err) {
    if (err instanceof GoogleApiError) return done({ error: "google_error" });
    throw err;
  }

  const drive = args.drive(accessToken);
  const counts = {
    added: 0,
    unchanged: 0,
    unreadable: 0,
    tooLarge: 0,
    noAccess: 0,
    limit: Math.max(0, ids.length - MAX_PICKED_FILES),
  };
  for (const id of ids.slice(0, MAX_PICKED_FILES)) {
    try {
      const file = await drive.getFile(id);
      const stored = await storeDocument({
        db,
        assignment,
        fileName: file.name,
        bytes: await drive.download(file, MAX_DOCUMENT_BYTES),
        parse: args.parse,
        driveFileId: id,
      });
      if (stored.status === "added" || stored.status === "updated") counts.added += 1;
      else if (stored.status === "duplicate") counts.unchanged += 1;
      else if (stored.status === "limit") counts.limit += 1;
      else counts.unreadable += 1;
    } catch (err) {
      if (err instanceof DriveFileTooLargeError) counts.tooLarge += 1;
      else if (err instanceof AiEngineError)
        return done({ ...counts, error: "engine_unavailable" });
      else if (err instanceof GoogleApiError) {
        // A switched-off API fails every file the same way: say that instead of "no access".
        if (err.reason === "SERVICE_DISABLED" || err.reason === "accessNotConfigured")
          return done({ ...counts, error: "drive_api_disabled" });
        if (err.category === "permission_denied" || err.category === "not_found")
          counts.noAccess += 1;
        else if (err.category === "invalid_request") counts.unreadable += 1;
        else return done({ ...counts, error: "google_error" });
      } else throw err;
    }
  }
  return done(counts);
}
