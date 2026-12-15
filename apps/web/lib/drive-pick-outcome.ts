/**
 * The result of adding files from Google Drive, carried back to the assignment page in the
 * query string: counts and fixed codes only, never file names or ids.
 */
const COUNTS = ["added", "unchanged", "unreadable", "tooLarge", "noAccess", "limit"] as const;

const ERRORS = {
  cancelled: "Google’s screen was closed or access wasn’t allowed.",
  nothing_picked: "No file was chosen.",
  google_error: "Google couldn’t complete the request. Try again, or upload the file instead.",
  drive_api_disabled:
    "The Google Drive API isn’t enabled in this server’s Google Cloud project. Enable it there, or upload the file instead.",
  engine_unavailable: "The AI engine isn’t running, so not every file could be read. Try again.",
} as const;

export type DrivePickError = keyof typeof ERRORS;
export type DrivePickOutcome = Partial<Record<(typeof COUNTS)[number], number>> & {
  error?: DrivePickError;
};

export function outcomeToQuery(o: DrivePickOutcome): string {
  const q = new URLSearchParams({ drive: o.error ?? "done" });
  for (const k of COUNTS) if (o[k]) q.set(k, String(o[k]));
  return q.toString();
}

/** Null when the page wasn't reached from the picker. Unknown values are ignored. */
export function outcomeFromQuery(q: { get(name: string): string | null }): DrivePickOutcome | null {
  const code = q.get("drive");
  if (code === null || (code !== "done" && !Object.hasOwn(ERRORS, code))) return null;
  const out: DrivePickOutcome = code === "done" ? {} : { error: code as DrivePickError };
  for (const k of COUNTS) {
    const n = Number(q.get(k) ?? "0");
    if (Number.isInteger(n) && n > 0 && n < 1000) out[k] = n;
  }
  return out;
}

const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;

/** Plain sentences for the student. `ok` is false when nothing new was added. */
export function describeOutcome(o: DrivePickOutcome): {
  ok: boolean;
  title: string;
  lines: string[];
} {
  const lines: string[] = [];
  if (o.unchanged) lines.push(`Already added, and not changed since: ${files(o.unchanged)}.`);
  if (o.unreadable)
    lines.push(
      `Couldn’t be read: ${files(o.unreadable)}. Acadely reads PDF, Word, text, and Google Docs, Sheets and Slides. Scanned pages without text can’t be read.`,
    );
  if (o.tooLarge) lines.push(`Larger than 20 MB, so not read: ${files(o.tooLarge)}.`);
  if (o.noAccess)
    lines.push(
      `Google didn’t let Acadely open ${files(o.noAccess)}. Download from Classroom and upload a copy instead.`,
    );
  if (o.limit) lines.push(`Skipped: ${files(o.limit)}. An assignment can have up to 10.`);
  if (o.error) lines.push(ERRORS[o.error]);
  if (o.added)
    return {
      ok: true,
      title: `Added ${files(o.added)} from Google Drive`,
      lines: [...lines, "Analyze the assignment to include what you added."],
    };
  return {
    ok: false,
    title: "No new file was added from Google Drive",
    lines: lines.length ? lines : [ERRORS.nothing_picked],
  };
}
