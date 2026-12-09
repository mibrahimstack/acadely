import { listConversations } from "@acadely/database";
import type { Metadata } from "next";
import { Suspense } from "react";
import { getCoursesAndSync, getLiveContext } from "@/features/app/live-context";
import { AssistantView } from "@/features/assistant/assistant-view";
import { PageHeader } from "@/features/workspace/page-header";
import { AssignmentListSkeleton } from "@/features/workspace/skeletons";
import { conversationView } from "@/lib/server/assistant";
import { appDb } from "@/lib/server/db";

export const metadata: Metadata = { title: "Assistant" };

async function Assistant() {
  const { user } = await getLiveContext();
  const db = await appDb();
  const [conversations, { courseDocs }] = await Promise.all([
    listConversations(db, user._id),
    getCoursesAndSync(),
  ]);
  return (
    <AssistantView
      conversations={conversations.map(conversationView)}
      courses={courseDocs
        .filter((c) => c.sourceStatus === "available")
        .map((c) => ({ id: c._id.toHexString(), name: c.name }))}
    />
  );
}

export default function AssistantPage() {
  return (
    <>
      <PageHeader
        title="Assistant"
        description="Ask about your courses. Answers cite your own materials, or say they aren’t there."
      />
      <Suspense fallback={<AssignmentListSkeleton />}>
        <Assistant />
      </Suspense>
    </>
  );
}
