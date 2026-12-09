import { readReason } from "./classroom";
import { categorizeStatus, GoogleApiError } from "./errors";

/**
 * Minimal read-only Gmail client (v1) for Phase 9. It lists messages matching a narrow
 * query and reads matched messages one at a time. Nothing is written to the mailbox.
 *
 * Verified against the Gmail API reference (2026-12-10): `users.messages.list` accepts `q`
 * in Gmail search syntax (not with the gmail.metadata scope), returns `{ id, threadId }`
 * per message and `nextPageToken`, max 500 per page. `users.messages.get` returns
 * `internalDate` (epoch ms as a string), and `payload` as a MessagePart tree
 * (`mimeType`, `filename`, `headers[]`, `body`, `parts[]`).
 */

const P = "https://www.googleapis.com/auth/";
/** Restricted scope: the narrowest one that can read message bodies (docs/google-integration.md §2.4). */
export const GMAIL_READONLY_SCOPE = `${P}gmail.readonly`;

export function gmailGranted(granted: readonly string[]): boolean {
  return granted.includes(GMAIL_READONLY_SCOPE);
}

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const PAGE_SIZE = 100;
const TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
/** Safety stop per scan. A narrow 30-day query should be far below this. */
export const MAX_MESSAGES_PER_SCAN = 300;

const DOMAIN = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** "@Uni.Edu.pk " → "uni.edu.pk"; null if it isn't a plain domain name. */
export function normalizeDomain(input: string): string | null {
  const d = input.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN.test(d) ? d : null;
}

/**
 * Gmail search query: recent mail from the student's school domains, excluding mail the
 * student sent. Gmail search is a pre-filter only; `senderMatches` decides in code.
 */
export function buildGmailQuery(domains: readonly string[], days: number): string {
  if (!domains.length) throw new Error("At least one domain is required");
  // Braces mean OR in Gmail search ("{from:amy from:david}" in Google's operator list).
  const from =
    domains.length === 1 ? `from:${domains[0]}` : `{${domains.map((d) => `from:${d}`).join(" ")}}`;
  return `newer_than:${days}d -from:me ${from}`;
}

/** The address inside a From header: `"Dr. A" <a@uni.edu>` → `a@uni.edu`. */
export function senderAddress(fromHeader: string): string | null {
  const angle = /<([^<>\s]+@[^<>\s]+)>/.exec(fromHeader);
  const bare = /([^\s<>"]+@[^\s<>"]+)/.exec(fromHeader);
  const addr = (angle?.[1] ?? bare?.[1] ?? "").toLowerCase();
  return addr.includes("@") ? addr : null;
}

/** True when the sender's domain is one of `domains` or a subdomain of one. */
export function senderMatches(fromHeader: string, domains: readonly string[]): boolean {
  const addr = senderAddress(fromHeader);
  if (!addr) return false;
  const host = addr.slice(addr.lastIndexOf("@") + 1);
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

export interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailMessagePart[];
}

export interface GmailMessageResource {
  id: string;
  threadId: string;
  internalDate?: string;
  payload?: GmailMessagePart;
  [key: string]: unknown;
}

export interface GmailMessage {
  id: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  subject: string;
  /** The first text/plain body part, decoded; null if none. */
  plain: string | null;
  /** The first text/html body part, decoded; null if none. Converted to text by the engine. */
  html: string | null;
}

function header(part: GmailMessagePart | undefined, name: string): string {
  const h = part?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value ?? "";
}

function decode(data: string): string {
  // Node's base64 decoder accepts both the standard and the URL-safe alphabet.
  return Buffer.from(data, "base64").toString("utf8");
}

/** Depth-first: the first inline (non-attachment) part of each text type. */
export function extractBodies(payload: GmailMessagePart | undefined): {
  plain: string | null;
  html: string | null;
} {
  let plain: string | null = null;
  let html: string | null = null;
  const visit = (p: GmailMessagePart | undefined) => {
    if (!p) return;
    const type = (p.mimeType ?? "").toLowerCase();
    const inline = !p.filename && !p.body?.attachmentId && p.body?.data;
    if (inline && type === "text/plain" && plain === null) plain = decode(p.body?.data ?? "");
    if (inline && type === "text/html" && html === null) html = decode(p.body?.data ?? "");
    for (const c of p.parts ?? []) visit(c);
  };
  visit(payload);
  return { plain, html };
}

export function toGmailMessage(m: GmailMessageResource): GmailMessage {
  const ms = Number(m.internalDate);
  return {
    id: m.id,
    threadId: m.threadId,
    receivedAt: new Date(Number.isFinite(ms) ? ms : 0),
    from: header(m.payload, "From"),
    subject: header(m.payload, "Subject"),
    ...extractBodies(m.payload),
  };
}

export interface GmailClientOptions {
  accessToken: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class GmailClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: GmailClientOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Ids of messages matching `q`, newest first, at most MAX_MESSAGES_PER_SCAN. */
  async listMessageIds(q: string): Promise<{ ids: string[]; truncated: boolean }> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const p = new URLSearchParams({ q, maxResults: String(PAGE_SIZE) });
      if (pageToken) p.set("pageToken", pageToken);
      const body = (await this.get(`/messages?${p.toString()}`)) as {
        messages?: { id: string }[];
        nextPageToken?: string;
      };
      for (const m of body.messages ?? []) ids.push(m.id);
      pageToken = body.nextPageToken || undefined;
      if (ids.length >= MAX_MESSAGES_PER_SCAN)
        return { ids: ids.slice(0, MAX_MESSAGES_PER_SCAN), truncated: true };
    } while (pageToken);
    return { ids, truncated: false };
  }

  async getMessage(id: string): Promise<GmailMessage> {
    const body = (await this.get(
      `/messages/${encodeURIComponent(id)}?format=full`,
    )) as GmailMessageResource;
    return toGmailMessage(body);
  }

  private async get(pathAndQuery: string): Promise<unknown> {
    let lastError: GoogleApiError | undefined;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${BASE}${pathAndQuery}`, {
          headers: { Authorization: `Bearer ${this.opts.accessToken}`, Accept: "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        lastError = new GoogleApiError("network", "Couldn't reach Gmail");
        await this.backoff(attempt, null);
        continue;
      }
      if (res.ok) return res.json();
      const error = new GoogleApiError(
        categorizeStatus(res.status),
        `Gmail API returned ${res.status}`,
        res.status,
        await readReason(res),
      );
      if (!error.retryable) throw error;
      lastError = error;
      await this.backoff(attempt, res.headers.get("retry-after"));
    }
    throw lastError ?? new GoogleApiError("unavailable", "Gmail request failed");
  }

  private async backoff(attempt: number, retryAfter: string | null): Promise<void> {
    if (attempt >= MAX_ATTEMPTS) return;
    const fromHeader = retryAfter ? Number(retryAfter) * 1000 : NaN;
    const exponential = 500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
    await this.sleep(Number.isFinite(fromHeader) ? Math.min(fromHeader, 30_000) : exponential);
  }
}
