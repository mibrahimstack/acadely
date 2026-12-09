import { describe, expect, it, vi } from "vitest";
import {
  buildGmailQuery,
  extractBodies,
  GmailClient,
  gmailGranted,
  GMAIL_READONLY_SCOPE,
  normalizeDomain,
  senderAddress,
  senderMatches,
  toGmailMessage,
} from "./gmail";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

describe("domains and senders", () => {
  it("normalizes domains and rejects anything else", () => {
    expect(normalizeDomain(" @Uni.Edu.PK ")).toBe("uni.edu.pk");
    expect(normalizeDomain("cs.example.edu")).toBe("cs.example.edu");
    for (const bad of ["", "edu", "a@b.edu", "uni edu.pk", "-uni.edu", "uni.edu/x", "*.edu"])
      expect(normalizeDomain(bad)).toBeNull();
  });

  it("builds a narrow query: recent, not from the student, from the school domains", () => {
    expect(buildGmailQuery(["uni.edu"], 30)).toBe("newer_than:30d -from:me from:uni.edu");
    expect(buildGmailQuery(["uni.edu", "cs.uni.edu"], 30)).toBe(
      "newer_than:30d -from:me {from:uni.edu from:cs.uni.edu}",
    );
    expect(() => buildGmailQuery([], 30)).toThrow();
  });

  it("matches the sender's domain in code, not by substring", () => {
    expect(senderAddress('"Dr. A, CS" <A.Teacher@Uni.edu>')).toBe("a.teacher@uni.edu");
    expect(senderAddress("plain@uni.edu")).toBe("plain@uni.edu");
    expect(senderMatches("Dr. A <a@uni.edu>", ["uni.edu"])).toBe(true);
    expect(senderMatches("Dr. A <a@cs.uni.edu>", ["uni.edu"])).toBe(true);
    expect(senderMatches("Spoof <a@notuni.edu>", ["uni.edu"])).toBe(false);
    expect(senderMatches("Spoof <a@uni.edu.evil.com>", ["uni.edu"])).toBe(false);
    // A display name containing the domain doesn't count; the address does.
    expect(senderMatches('"a@uni.edu" <x@evil.com>', ["uni.edu"])).toBe(false);
    expect(senderMatches("no address", ["uni.edu"])).toBe(false);
  });

  it("detects the granted scope", () => {
    expect(gmailGranted([GMAIL_READONLY_SCOPE])).toBe(true);
    expect(gmailGranted(["https://www.googleapis.com/auth/gmail.metadata"])).toBe(false);
  });
});

describe("message bodies", () => {
  it("takes the first inline text/plain and text/html parts, skipping attachments", () => {
    const bodies = extractBodies({
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            { mimeType: "text/plain", body: { data: b64("Lab 3 is due March 6. ünï") } },
            { mimeType: "text/html", body: { data: b64("<p>Lab 3 is due <b>March 6</b></p>") } },
          ],
        },
        { mimeType: "text/plain", filename: "notes.txt", body: { attachmentId: "x", size: 9 } },
      ],
    });
    expect(bodies.plain).toBe("Lab 3 is due March 6. ünï");
    expect(bodies.html).toBe("<p>Lab 3 is due <b>March 6</b></p>");
  });

  it("decodes standard base64 too, and reads headers case-insensitively", () => {
    const m = toGmailMessage({
      id: "m1",
      threadId: "t1",
      internalDate: "1796860800000",
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "from", value: "T <t@uni.edu>" },
          { name: "SUBJECT", value: "Deadline moved" },
        ],
        body: { data: Buffer.from("a+b/c?").toString("base64") },
      },
    });
    expect(m).toMatchObject({ from: "T <t@uni.edu>", subject: "Deadline moved", plain: "a+b/c?" });
    expect(m.receivedAt.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(m.html).toBeNull();
  });
});

describe("Gmail client", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("pages through the listing with the query and the bearer token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ messages: [{ id: "a" }, { id: "b" }], nextPageToken: "p2" }))
      .mockResolvedValueOnce(json({ messages: [{ id: "c" }] }));
    const client = new GmailClient({ accessToken: "at", fetch: fetchMock, sleep: async () => {} });
    expect(await client.listMessageIds("newer_than:30d from:uni.edu")).toEqual({
      ids: ["a", "b", "c"],
      truncated: false,
    });
    const first = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(first.pathname).toBe("/gmail/v1/users/me/messages");
    expect(first.searchParams.get("q")).toBe("newer_than:30d from:uni.edu");
    expect(new URL(fetchMock.mock.calls[1]?.[0] as string).searchParams.get("pageToken")).toBe(
      "p2",
    );
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer at",
    });
  });

  it("an empty mailbox listing has no messages field", async () => {
    const client = new GmailClient({
      accessToken: "at",
      fetch: vi.fn().mockResolvedValue(json({ resultSizeEstimate: 0 })),
    });
    expect(await client.listMessageIds("q")).toEqual({ ids: [], truncated: false });
  });

  it("retries 5xx, and maps 403 (scope missing or API disabled) without retrying", async () => {
    const retry = vi
      .fn()
      .mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ id: "m", threadId: "t", payload: {} }));
    const client = new GmailClient({ accessToken: "at", fetch: retry, sleep: async () => {} });
    expect((await client.getMessage("m")).id).toBe("m");
    expect(retry).toHaveBeenCalledTimes(2);

    const denied = vi
      .fn()
      .mockResolvedValue(
        json(
          { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } },
          403,
        ),
      );
    const c2 = new GmailClient({ accessToken: "at", fetch: denied, sleep: async () => {} });
    await expect(c2.getMessage("m")).rejects.toMatchObject({
      category: "permission_denied",
      reason: "SERVICE_DISABLED",
    });
    expect(denied).toHaveBeenCalledTimes(1);
  });
});
