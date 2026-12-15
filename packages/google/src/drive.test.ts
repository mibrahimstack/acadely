import { describe, expect, it, vi } from "vitest";
import {
  buildDrivePickerUrl,
  DRIVE_FILE_SCOPE,
  DriveClient,
  DriveFileTooLargeError,
  parsePickedFileIds,
} from "./drive";
import { createOAuthClient } from "./oauth";

const ID_A = "1AbCdEfGhIjKlMnOp";
const ID_B = "2AbCdEfGhIjKlMnOp";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("Drive picker URL", () => {
  const client = createOAuthClient({
    clientId: "cid",
    clientSecret: "SECRET",
    redirectUri: "http://localhost:3000/api/auth/google/callback",
  });

  it("asks only for drive.file, for one use, limited to the given files", () => {
    const url = new URL(
      buildDrivePickerUrl(client, {
        state: "st",
        codeChallenge: "ch",
        fileIds: [ID_A, ID_B],
        loginHint: "sam@uni.edu",
      }),
    );
    const q = Object.fromEntries(url.searchParams);
    expect(q).toMatchObject({
      scope: DRIVE_FILE_SCOPE,
      trigger_onepick: "true",
      allow_multiple: "true",
      prompt: "consent",
      access_type: "online",
      file_ids: `${ID_A},${ID_B}`,
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
      login_hint: "sam@uni.edu",
    });
    // The token must cover the picked files only, not the Classroom and Gmail grants too.
    expect(q).not.toHaveProperty("include_granted_scopes");
    expect(url.toString()).not.toContain("SECRET");
  });

  it("parses picked ids and drops anything malformed", () => {
    expect(parsePickedFileIds(`${ID_A}, ${ID_B},${ID_A}`)).toEqual([ID_A, ID_B]);
    expect(parsePickedFileIds("../../etc/passwd,x,<script>")).toEqual([]);
    expect(parsePickedFileIds(null)).toEqual([]);
  });
});

describe("DriveClient", () => {
  it("reads metadata and downloads a normal file", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json({ id: ID_A, name: "quiz.docx", mimeType: "application/msword", size: "3" }),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    const drive = new DriveClient({ accessToken: "at", fetch: fetchMock });
    const file = await drive.getFile(ID_A);
    expect(file).toEqual({ id: ID_A, name: "quiz.docx", mimeType: "application/msword", size: 3 });
    expect([...(await drive.download(file, 10))]).toEqual([1, 2, 3]);
    expect(new URL(fetchMock.mock.calls[1]?.[0] as string).searchParams.get("alt")).toBe("media");
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer at",
    });
  });

  it("exports Google Docs as Word and Slides as PDF", async () => {
    for (const [mimeType, expected] of [
      ["application/vnd.google-apps.document", "wordprocessingml.document"],
      ["application/vnd.google-apps.presentation", "application/pdf"],
    ] as const) {
      const fetchMock = vi.fn().mockResolvedValue(new Response("x"));
      const drive = new DriveClient({ accessToken: "at", fetch: fetchMock });
      await drive.download({ id: ID_A, name: "n", mimeType, size: null }, 10);
      const url = new URL(fetchMock.mock.calls[0]?.[0] as string);
      expect(url.pathname).toBe(`/drive/v3/files/${ID_A}/export`);
      expect(url.searchParams.get("mimeType")).toContain(expected);
    }
  });

  it("refuses files over the limit, by declared size and by actual bytes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array(50)));
    const drive = new DriveClient({ accessToken: "at", fetch: fetchMock });
    const f = { id: ID_A, name: "n", mimeType: "application/pdf" };
    await expect(drive.download({ ...f, size: 11 }, 10)).rejects.toThrow(DriveFileTooLargeError);
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(drive.download({ ...f, size: null }, 10)).rejects.toThrow(DriveFileTooLargeError);
  });

  it("reports Google's reason when the API is off or the file isn't shared", async () => {
    const off = json(
      { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } },
      403,
    );
    const drive = (res: Response) =>
      new DriveClient({ accessToken: "at", fetch: vi.fn().mockResolvedValue(res) });
    await expect(drive(off).getFile(ID_A)).rejects.toMatchObject({
      category: "permission_denied",
      reason: "SERVICE_DISABLED",
    });
    await expect(drive(json({}, 404)).getFile(ID_A)).rejects.toMatchObject({
      category: "not_found",
    });
  });
});
