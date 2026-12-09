import { z } from "zod";

const objectId = z.string().regex(/^[a-f0-9]{24}$/, "Must be an id");
const question = z
  .string()
  .trim()
  .min(1, "Ask a question")
  .max(2000, "Keep questions under 2,000 characters");

/** POST /api/assistant/conversations (docs/api-reference.md): start with a first question. */
export const startConversationSchema = z.strictObject({
  question,
  courseId: objectId.nullish(),
});

/** POST /api/assistant/conversations/:id/messages. */
export const askSchema = z.strictObject({ question });
