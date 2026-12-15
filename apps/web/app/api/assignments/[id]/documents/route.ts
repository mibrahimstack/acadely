import { AiEngineError } from "@acadely/ai-client";
import { listAssignmentDocuments, MAX_DOCUMENTS_PER_ASSIGNMENT } from "@acadely/database";
import { assignmentDetail } from "@/features/app/assignment-views";
import { aiEngine } from "@/lib/server/analysis";
import { requestIndexing } from "@/lib/server/indexing";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { ownAssignment } from "@/lib/server/assignment-route";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";
import { MAX_DOCUMENT_BYTES, storeDocument } from "@/lib/server/store-document";

/** Multipart framing adds a little to the file itself. */
const MAX_REQUEST_BYTES = MAX_DOCUMENT_BYTES + 64 * 1024;

/** GET /api/assignments/:id/documents: files the student shared for this assignment. */
export async function GET(request: Request, ctx: RouteContext<"/api/assignments/[id]/documents">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  const documents = await listAssignmentDocuments(db, guard.current.user._id, found.assignment._id);
  const items = assignmentDetail(found.assignment, { documents }).attachments.filter(
    (f) => f.origin === "upload",
  );
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/assignments/:id/documents (multipart `file`): share a PDF, DOCX or TXT file for
 * analysis. The type is detected from the bytes by the AI engine, not from the name or the
 * browser's MIME type. Only the extracted text is stored; files that can't be read are
 * refused with the reason and nothing is saved. 201 with the file summary.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/assignments/[id]/documents">) {
  const guard = await guardApi(request, { rateLimit: limits.upload });
  if (!guard.ok) return guard.response;
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_REQUEST_BYTES)
    return apiError("PAYLOAD_TOO_LARGE", "Files can be up to 20 MB.");

  const db = await appDb();
  const userId = guard.current.user._id;
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  const assignment = found.assignment;

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return apiError("VALIDATION_ERROR", "Send the file as multipart form data in a `file` field.");
  }
  if (!(file instanceof File)) {
    return apiError("VALIDATION_ERROR", "Choose a file to upload.", [
      { path: "file", issue: "required" },
    ]);
  }
  if (file.size > MAX_DOCUMENT_BYTES)
    return apiError("PAYLOAD_TOO_LARGE", "Files can be up to 20 MB.");
  if (file.size === 0) return apiError("VALIDATION_ERROR", "The file is empty.");

  let stored;
  try {
    stored = await storeDocument({
      db,
      assignment,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      parse: (bytes) => aiEngine().parse(bytes),
    });
  } catch (err) {
    if (!(err instanceof AiEngineError)) throw err;
    return apiError(
      "UPSTREAM_ERROR",
      "The AI engine isn't available, so the file couldn't be read. Nothing was saved.",
      [{ path: "service", issue: err.category }],
    );
  }
  if (stored.status === "limit")
    return apiError(
      "CONFLICT",
      `An assignment can have up to ${MAX_DOCUMENTS_PER_ASSIGNMENT} files. Remove one first.`,
    );
  if (stored.status === "duplicate")
    return apiError("CONFLICT", "This file is already shared for this assignment.");
  if (stored.status === "unreadable")
    return apiError(
      "UNSUPPORTED_MEDIA_TYPE",
      stored.reason ?? "This file couldn't be read. Nothing was saved.",
    );
  const { doc } = stored;

  await requestIndexing(userId);
  const summary = assignmentDetail(assignment, { documents: [doc] }).attachments.find(
    (f) => f.id === doc._id.toHexString(),
  );
  return Response.json(summary, { status: 201 });
}
