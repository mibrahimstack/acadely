import { CodeChallengeMethod, type OAuth2Client } from "google-auth-library";
import { readReason } from "./classroom";
import { categorizeStatus, GoogleApiError } from "./errors";

/**
 * Google Drive, limited to files the student picks (docs/google-integration.md §2.3).
 *
 * Uses the Google Picker's OAuth-URL flow (`trigger_onepick`), read from Google's "Picker for
 * desktop and mobile apps" guide on 2026-12-15: Google shows the consent screen and the picker
 * itself, then redirects back with `code` and `picked_file_ids`. Nothing Google-related runs in
 * our pages, and no token or API key reaches the browser. The guide says `drive.file` can't be
 * combined with any other scope in this flow, so this is never mixed with sign-in.
 */
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

const BASE = "https://www.googleapis.com/drive/v3/files";
const METADATA_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const FILE_ID = /^[A-Za-z0-9_-]{10,200}$/;

/** Google's own formats have no bytes to download; they're exported as a type Acadely can read. */
const EXPORT_AS: Record<string, string> = {
  "application/vnd.google-apps.document":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.google-apps.presentation": "application/pdf",
  "application/vnd.google-apps.spreadsheet": "application/pdf",
};

export function isDriveFileId(id: string): boolean {
  return FILE_ID.test(id);
}

export interface DrivePickerUrlOptions {
  state: string;
  codeChallenge: string;
  /** Limits the picker to these files (the assignment's own attachments). */
  fileIds: readonly string[];
  loginHint?: string;
}

export function buildDrivePickerUrl(client: OAuth2Client, opts: DrivePickerUrlOptions): string {
  const url = new URL(
    client.generateAuthUrl({
      access_type: "online", // used once, right away: no refresh token is asked for
      scope: [DRIVE_FILE_SCOPE],
      state: opts.state,
      code_challenge_method: CodeChallengeMethod.S256,
      code_challenge: opts.codeChallenge,
      prompt: "consent", // required by the picker flow
      ...(opts.loginHint ? { login_hint: opts.loginHint } : {}),
    }),
  );
  url.searchParams.set("trigger_onepick", "true");
  url.searchParams.set("allow_multiple", "true");
  if (opts.fileIds.length) url.searchParams.set("file_ids", opts.fileIds.join(","));
  return url.toString();
}

/** The redirect's `picked_file_ids`: comma-separated, deduplicated, malformed ids dropped. */
export function parsePickedFileIds(value: string | null | undefined): string[] {
  const ids = (value ?? "").split(",").map((s) => s.trim());
  return [...new Set(ids.filter(isDriveFileId))];
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  /** Null for Google Docs, Sheets and Slides, which have no size until exported. */
  size: number | null;
}

/** The file is larger than the caller allows. */
export class DriveFileTooLargeError extends Error {
  constructor() {
    super("The Drive file is too large");
    this.name = "DriveFileTooLargeError";
  }
}

/** Read-only: metadata and content of single files. Nothing is listed, changed or shared. */
export class DriveClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: { accessToken: string; fetch?: typeof fetch }) {
    this.fetchImpl = opts.fetch ?? fetch;
  }

  async getFile(id: string): Promise<DriveFile> {
    const res = await this.get(
      `/${encodeURIComponent(id)}?fields=id,name,mimeType,size&supportsAllDrives=true`,
      METADATA_TIMEOUT_MS,
    );
    const f = (await res.json()) as {
      id: string;
      name?: string;
      mimeType?: string;
      size?: string;
    };
    const size = Number(f.size);
    return {
      id: f.id,
      name: f.name ?? "Drive file",
      mimeType: f.mimeType ?? "application/octet-stream",
      size: f.size !== undefined && Number.isFinite(size) ? size : null,
    };
  }

  /** The file's bytes (Google formats are exported). Stops as soon as `maxBytes` is passed. */
  async download(file: DriveFile, maxBytes: number): Promise<Uint8Array> {
    if (file.size !== null && file.size > maxBytes) throw new DriveFileTooLargeError();
    const id = encodeURIComponent(file.id);
    const exportType = EXPORT_AS[file.mimeType];
    const res = await this.get(
      exportType
        ? `/${id}/export?mimeType=${encodeURIComponent(exportType)}`
        : `/${id}?alt=media&supportsAllDrives=true`,
      DOWNLOAD_TIMEOUT_MS,
    );
    const reader = res.body?.getReader();
    if (!reader) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new DriveFileTooLargeError();
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof DriveFileTooLargeError) throw err;
      throw new GoogleApiError("network", "The download from Google Drive was interrupted");
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  private async get(pathAndQuery: string, timeoutMs: number): Promise<Response> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${BASE}${pathAndQuery}`, {
        headers: { Authorization: `Bearer ${this.opts.accessToken}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new GoogleApiError("network", "Couldn't reach Google Drive");
    }
    if (res.ok) return res;
    throw new GoogleApiError(
      categorizeStatus(res.status),
      `Drive API returned ${res.status}`,
      res.status,
      await readReason(res),
    );
  }
}
