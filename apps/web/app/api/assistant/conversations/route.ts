import { createConversation, listConversations } from "@acadely/database";
import { startConversationSchema } from "@acadely/validation";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { ask, conversationView, messageViews } from "@/lib/server/assistant";
import { appDb } from "@/lib/server/db";
import { getStudentTimeZone } from "@/lib/server/student-timezone";
import { limits } from "@/lib/server/rate-limit";

/** GET /api/assistant/conversations: the student's conversations, most recent first. */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const list = await listConversations(db, guard.current.user._id);
  return Response.json(
    { conversations: list.map(conversationView) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * POST /api/assistant/conversations { question, courseId? }: start a conversation with its
 * first question. Answers come only from the student's own synced and uploaded materials.
 * 201 { conversation, messages: [question, answer] }.
 */
export async function POST(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.assistant });
  if (!guard.ok) return guard.response;
  const parsed = startConversationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const db = await appDb();
  const userId = guard.current.user._id;
  let courseId: ObjectId | null = null;
  if (parsed.data.courseId) {
    courseId = new ObjectId(parsed.data.courseId);
    const owned = await db.collection("courses").countDocuments({ _id: courseId, userId });
    if (!owned) return apiError("NOT_FOUND", "Course not found.");
  }
  const conversation = await createConversation(db, userId, courseId, parsed.data.question);
  const { student, assistant } = await ask(
    db,
    conversation,
    parsed.data.question,
    (await getStudentTimeZone()).timezone,
  );
  return Response.json(
    {
      conversation: conversationView(conversation),
      messages: await messageViews(db, [student, assistant]),
    },
    { status: 201 },
  );
}
