import { AiEngineError, type ParseResponse } from "@acadely/ai-client";
import {
  closeMongo,
  ensureDatabase,
  findOrCreateUserForGoogle,
  getDb,
  getGoogleAccountCredentials,
  listAssignmentDocuments,
  listAssignments,
  listAudit,
  listCourses,
  MAX_DOCUMENTS_PER_ASSIGNMENT,
  syncCourseAssignments,
  syncCourseListing,
  upsertGoogleAccount,
  type AssignmentDoc,
} from "@acadely/database";
import { DriveFileTooLargeError, GoogleApiError, type DriveFile } from "@acadely/google";
import { encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import type { Db, ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { completeSignIn, type GoogleAuthDeps } from "./auth-service";
import { completeDrivePick, startDrivePick, type DriveReader } from "./drive-pick";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a fake Google and a fake file parser. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));
const QUIZ = "quizFileId_0001";
const RUBRIC = "rubricFileId_02";

const parsed = (text: string): ParseResponse => ({
  status: "processed",
  kind: "docx",
  text,
  pages: [],
  truncated: false,
  reason: null,
});
const parseText = async (bytes: Uint8Array) => parsed(new TextDecoder().decode(bytes));

function fakeGoogle() {
  const seen: { state?: string; fileIds?: readonly string[]; loginHint?: string } = {};
  const google = {
    createPkcePair: async () => ({ verifier: "verifier-xyz", challenge: "challenge-xyz" }),
    drivePickerUrl: (o: { state: string; fileIds: readonly string[]; loginHint?: string }) => {
      Object.assign(seen, o);
      return "https://accounts.google.com/picker";
    },
    exchangeCode: vi.fn(async () => ({
      accessToken: "drive-only-token",
      refreshToken: null,
      expiresAt: null,
      idToken: null,
      grantedScopes: ["https://www.googleapis.com/auth/drive.file"],
    })),
  };
  return { google, seen };
}

function fakeDrive(content: Record<string, string | Error>): DriveReader {
  const read = (id: string) => {
    const c = content[id] ?? new GoogleApiError("not_found", "no such file", 404);
    if (c instanceof Error) throw c;
    return c;
  };
  return {
    getFile: async (id): Promise<DriveFile> => {
      read(id);
      return { id, name: `${id}.docx`, mimeType: "application/x-docx", size: 1 };
    },
    download: async (f) => new TextEncoder().encode(read(f.id)),
  };
}

describe.skipIf(!enabled)("adding files from Google Drive (real MongoDB, fake Google)", () => {
  let db: Db;
  let n = 0;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_drive_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function student(): Promise<{ userId: ObjectId; assignment: AssignmentDoc }> {
    const sub = `g-${++n}`;
    const { user } = await findOrCreateUserForGoogle(db, {
      sub,
      email: `${sub}@uni.edu`,
      name: "Sam",
      picture: null,
    });
    const accountId = await upsertGoogleAccount(db, {
      userId: user._id,
      sub,
      email: `${sub}@uni.edu`,
      hostedDomain: null,
      accessToken: encrypt("classroom-token", keyring),
      refreshToken: encrypt("classroom-refresh", keyring),
      expiresAt: null,
      grantedScopes: ["openid"],
    });
    await syncCourseListing(db, user._id, accountId, [
      {
        providerCourseId: `c-${n}`,
        name: "CS 301",
        section: null,
        description: null,
        room: null,
        courseState: "ACTIVE",
        sourceUrl: null,
        providerUpdatedAt: null,
        raw: {},
      },
    ]);
    const course = (await listCourses(db, user._id))[0]!;
    await syncCourseAssignments(db, {
      userId: user._id,
      connectedAccountId: accountId,
      courseId: course._id,
      providerCourseId: course.providerCourseId,
      submissions: [],
      listing: [
        {
          providerAssignmentId: "a1",
          title: "Quiz",
          description: null,
          due: null,
          sourceUrl: null,
          providerCreatedAt: null,
          providerUpdatedAt: null,
          workType: "ASSIGNMENT",
          maxPoints: 4,
          state: "PUBLISHED",
          materials: [
            { kind: "drive", id: QUIZ, title: "quiz.docx", url: null },
            { kind: "drive", id: RUBRIC, title: "rubric.docx", url: null },
            { kind: "link", id: null, title: "A link", url: "https://example.org" },
          ],
          raw: {},
        },
      ],
    });
    return { userId: user._id, assignment: (await listAssignments(db, user._id))[0]! };
  }

  async function pick(
    s: { userId: ObjectId; assignment: AssignmentDoc },
    over: {
      content?: Record<string, string | Error>;
      picked?: string | null;
      error?: string;
      code?: string | null;
      binding?: string;
      as?: ObjectId | null;
      parse?: (b: Uint8Array) => Promise<ParseResponse>;
    } = {},
  ) {
    const { google, seen } = fakeGoogle();
    const start = await startDrivePick({ db, keyring, google, ...s, loginHint: "s@uni.edu" });
    const tokens: string[] = [];
    const complete = () =>
      completeDrivePick({
        db,
        keyring,
        google,
        drive: (t) => {
          tokens.push(t);
          return fakeDrive(over.content ?? { [QUIZ]: "Answer all four questions." });
        },
        parse: over.parse ?? parseText,
        query: {
          code: over.code === undefined ? "code" : over.code,
          state: seen.state!,
          error: over.error ?? null,
          picked: over.picked === undefined ? QUIZ : over.picked,
        },
        browserBinding: over.binding ?? start.browserBinding,
        userId: over.as === undefined ? s.userId : over.as,
      });
    return { result: await complete(), complete, seen, google, tokens };
  }

  it("offers only the assignment's Drive files and stores the picked one's text", async () => {
    const s = await student();
    const { result, seen, tokens } = await pick(s);
    expect(seen.fileIds).toEqual([QUIZ, RUBRIC]);
    expect(seen.loginHint).toBe("s@uni.edu");
    expect(result).toMatchObject({ ok: true, changed: true, outcome: { added: 1 } });
    expect(tokens).toEqual(["drive-only-token"]);
    const docs = await listAssignmentDocuments(db, s.userId, s.assignment._id);
    expect(docs).toMatchObject([
      {
        origin: "drive",
        driveFileId: QUIZ,
        fileName: `${QUIZ}.docx`,
        processingStatus: "processed",
      },
    ]);
    expect((await listAudit(db, s.userId)).map((e) => e.action)).toContain(
      "document.picked_from_drive",
    );
  });

  it("never stores the Drive token or touches the Classroom connection", async () => {
    const s = await student();
    const before = await getGoogleAccountCredentials(db, s.userId);
    await pick(s);
    expect(await getGoogleAccountCredentials(db, s.userId)).toEqual(before);
    for (const { name } of await db.listCollections().toArray()) {
      const all = JSON.stringify(await db.collection(name).find().toArray());
      expect(all).not.toContain("drive-only-token");
    }
  });

  it("only the student and browser that started it can finish it, once", async () => {
    const s = await student();
    const other = await student();
    for (const over of [{ as: other.userId }, { as: null }, { binding: "another-browser" }]) {
      const { result, google } = await pick(s, over);
      expect(result).toEqual({ ok: false });
      expect(google.exchangeCode).not.toHaveBeenCalled();
    }
    const { result, complete } = await pick(s);
    expect(result.ok).toBe(true);
    expect(await complete()).toEqual({ ok: false }); // replay
  });

  it("a file-picking state can't be used to sign in", async () => {
    const s = await student();
    const { google, seen } = fakeGoogle();
    const start = await startDrivePick({ db, keyring, google, ...s });
    const result = await completeSignIn({
      db,
      keyring,
      google: google as unknown as GoogleAuthDeps,
      query: { code: "code", state: seen.state!, error: null },
      browserBinding: start.browserBinding,
      userAgent: null,
    });
    expect(result).toEqual({ ok: false, error: "state_invalid" });
    expect(google.exchangeCode).not.toHaveBeenCalled();
  });

  it("picking a changed file again replaces the old copy; an unchanged one is left alone", async () => {
    const s = await student();
    await pick(s, { content: { [QUIZ]: "v1" } });
    expect((await pick(s, { content: { [QUIZ]: "v1" } })).result).toMatchObject({
      changed: false,
      outcome: { added: 0, unchanged: 1 },
    });
    expect((await pick(s, { content: { [QUIZ]: "v2" } })).result).toMatchObject({
      changed: true,
      outcome: { added: 1 },
    });
    expect(await listAssignmentDocuments(db, s.userId, s.assignment._id)).toHaveLength(1);
  });

  it("reports each file's problem and still keeps the good ones", async () => {
    const s = await student();
    const denied = "deniedFileId_03";
    const { result } = await pick(s, {
      picked: [QUIZ, RUBRIC, denied, "goneFileId_0004", "scanFileId_0005"].join(","),
      content: {
        [QUIZ]: "Answer all.",
        [RUBRIC]: new DriveFileTooLargeError(),
        [denied]: new GoogleApiError("permission_denied", "no", 403, "PERMISSION_DENIED"),
        scanFileId_0005: "SCAN",
      },
      parse: async (b) => {
        const text = new TextDecoder().decode(b);
        return text === "SCAN"
          ? { ...parsed(""), status: "unsupported", reason: "No text" }
          : parsed(text);
      },
    });
    expect(result).toMatchObject({
      outcome: { added: 1, tooLarge: 1, noAccess: 2, unreadable: 1 },
    });
  });

  it("explains a cancelled screen, an empty choice, a disabled API and a stopped engine", async () => {
    const s = await student();
    const outcome = async (over: Parameters<typeof pick>[1]) => {
      const { result } = await pick(s, over);
      return result.ok ? result.outcome.error : "not ok";
    };
    expect(await outcome({ error: "access_denied", code: null })).toBe("cancelled");
    expect(await outcome({ picked: null })).toBe("nothing_picked");
    const off = new GoogleApiError("permission_denied", "off", 403, "SERVICE_DISABLED");
    expect(await outcome({ content: { [QUIZ]: off } })).toBe("drive_api_disabled");
    const parse = () => Promise.reject(new AiEngineError("ai_engine_unreachable", true, "down"));
    expect(await outcome({ parse })).toBe("engine_unavailable");
    expect(await listAssignmentDocuments(db, s.userId, s.assignment._id)).toHaveLength(0);
  });

  it("keeps to the per-assignment file limit", async () => {
    const s = await student();
    const ids = Array.from(
      { length: MAX_DOCUMENTS_PER_ASSIGNMENT + 2 },
      (_, i) => `fileId_${1000 + i}`,
    );
    const { result } = await pick(s, {
      picked: ids.join(","),
      content: Object.fromEntries(ids.map((id) => [id, `text of ${id}`])),
    });
    expect(result).toMatchObject({ outcome: { added: MAX_DOCUMENTS_PER_ASSIGNMENT, limit: 2 } });
  });
});
