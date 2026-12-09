import { ObjectId, type Db } from "mongodb";
import type { ConversationDoc, MessageDoc } from "../types";

const conversations = (db: Db) => db.collection<ConversationDoc>("conversations");
const messages = (db: Db) => db.collection<MessageDoc>("messages");

export const CONVERSATION_TITLE_CHARS = 80;
export const MAX_MESSAGES_PER_CONVERSATION = 200;

function titleFrom(question: string): string {
  const flat = question.split(/\s+/).join(" ").trim();
  return flat.length <= CONVERSATION_TITLE_CHARS
    ? flat
    : `${flat.slice(0, CONVERSATION_TITLE_CHARS - 1).trimEnd()}…`;
}

export async function createConversation(
  db: Db,
  userId: ObjectId,
  courseId: ObjectId | null,
  firstQuestion: string,
  now = new Date(),
): Promise<ConversationDoc> {
  const doc: ConversationDoc = {
    _id: new ObjectId(),
    userId,
    courseId,
    title: titleFrom(firstQuestion),
    createdAt: now,
    updatedAt: now,
  };
  await conversations(db).insertOne(doc);
  return doc;
}

export function listConversations(db: Db, userId: ObjectId, limit = 50) {
  return conversations(db).find({ userId }).sort({ updatedAt: -1, _id: -1 }).limit(limit).toArray();
}

export function getConversation(db: Db, userId: ObjectId, conversationId: ObjectId) {
  return conversations(db).findOne({ _id: conversationId, userId });
}

export function listMessages(db: Db, userId: ObjectId, conversationId: ObjectId) {
  return messages(db)
    .find({ userId, conversationId })
    .sort({ createdAt: 1, _id: 1 })
    .limit(MAX_MESSAGES_PER_CONVERSATION)
    .toArray();
}

export function countMessages(db: Db, userId: ObjectId, conversationId: ObjectId) {
  return messages(db).countDocuments({ userId, conversationId });
}

export type NewMessage = Omit<MessageDoc, "_id" | "createdAt">;

export async function addMessage(
  db: Db,
  message: NewMessage,
  now = new Date(),
): Promise<MessageDoc> {
  const doc: MessageDoc = { _id: new ObjectId(), ...message, createdAt: now };
  await messages(db).insertOne(doc);
  await conversations(db).updateOne(
    { _id: message.conversationId, userId: message.userId },
    { $set: { updatedAt: now } },
  );
  return doc;
}

/** Deletes the conversation and its messages. False if unknown or another student's. */
export async function deleteConversation(
  db: Db,
  userId: ObjectId,
  conversationId: ObjectId,
): Promise<boolean> {
  const res = await conversations(db).deleteOne({ _id: conversationId, userId });
  if (res.deletedCount === 0) return false;
  await messages(db).deleteMany({ userId, conversationId });
  return true;
}
