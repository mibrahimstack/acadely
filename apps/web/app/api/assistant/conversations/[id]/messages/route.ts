import {
  countMessages,
  getConversation,
  listMessages,
  MAX_MESSAGES_PER_CONVERSATION,
} from "@acadely/database";
import { askSchema } from "@acadely/validation";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { ask, conversationView, messageViews } from "@/lib/server/assistant";
import { appDb } from "@/lib/server/db";
import { getStudentTimeZone } from "@/lib/server/student-timezone";
import { limits } from "@/lib/server/rate-limit";

type Ctx = RouteContext<"/api/assistant/conversations/[id]/messages">;

async function own(request: Request, ctx: Ctx, rateLimited: boolean) {
  const guard = await guardApi(request, rateLimited ? { rateLimit: limits.assistant } : undefined);
  if (!guard.ok) return { ok: false as const, response: guard.response };
  const { id } = await ctx.params;
  const notFound = {
    ok: false as const,
    response: apiError("NOT_FOUND", "Conversation not found."),
  };
  if (!ObjectId.isValid(id)) return notFound;
  const db = await appDb();
  const conversation = await getConversation(db, guard.current.user._id, new ObjectId(id));
  return conversation ? { ok: true as const, db, conversation } : notFound;
}

/** GET /api/assistant/conversations/:id/messages: the conversation and its messages, oldest first. */
export async function GET(request: Request, ctx: Ctx) {
  const found = await own(request, ctx, false);
  if (!found.ok) return found.response;
  const { db, conversation } = found;
  const list = await listMessages(db, conversation.userId, conversation._id);
  return Response.json(
    { conversation: conversationView(conversation), messages: await messageViews(db, list) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * POST /api/assistant/conversations/:id/messages { question }: ask a follow-up. Each question
 * is answered on its own (earlier turns aren't sent to the model). 201 { messages: [q, a] }.
 */
export async function POST(request: Request, ctx: Ctx) {
  const found = await own(request, ctx, true);
  if (!found.ok) return found.response;
  const parsed = askSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const { db, conversation } = found;
  if (
    (await countMessages(db, conversation.userId, conversation._id)) + 2 >
    MAX_MESSAGES_PER_CONVERSATION
  ) {
    return apiError("CONFLICT", "This conversation is full. Start a new one.");
  }
  const { student, assistant } = await ask(
    db,
    conversation,
    parsed.data.question,
    (await getStudentTimeZone()).timezone,
  );
  return Response.json({ messages: await messageViews(db, [student, assistant]) }, { status: 201 });
}
