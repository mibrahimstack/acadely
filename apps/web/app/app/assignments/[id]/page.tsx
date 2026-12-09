import {
  getAssignment,
  getAssignmentAnalysis,
  getAssignmentPlan,
  listAssignmentConflicts,
  listAssignmentDocuments,
  listAssignmentVersions,
  listClaimsByIds,
} from "@acadely/database";
import { ObjectId } from "mongodb";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { assignmentDetail, conflictViews, historyEntries } from "@/features/app/assignment-views";
import { getAssignmentsData, getLiveContext } from "@/features/app/live-context";
import { AssignmentDetailView } from "@/features/assignments/detail/assignment-detail-view";
import { DetailSkeleton } from "@/features/workspace/skeletons";
import { appDb } from "@/lib/server/db";

export const metadata: Metadata = { title: "Assignment" };

/**
 * Ownership is enforced by the query ({ _id, userId }): another student's id simply isn't
 * found. Unknown ids render the not-found UI (200 + noindex, as for the demo; see frontend.md).
 */
async function AssignmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ObjectId.isValid(id)) notFound();
  const [{ user, now, timezone }, { courses }] = await Promise.all([
    getLiveContext(),
    getAssignmentsData(),
  ]);
  const db = await appDb();
  const assignmentId = new ObjectId(id);
  const doc = await getAssignment(db, user._id, assignmentId);
  if (!doc) notFound();
  const [versions, documents, analysis, plan, conflictDocs] = await Promise.all([
    listAssignmentVersions(db, user._id, assignmentId),
    listAssignmentDocuments(db, user._id, assignmentId),
    getAssignmentAnalysis(db, user._id, assignmentId),
    getAssignmentPlan(db, user._id, assignmentId),
    listAssignmentConflicts(db, user._id, assignmentId),
  ]);
  const claims = await listClaimsByIds(
    db,
    user._id,
    conflictDocs.flatMap((c) => (c.claimId ? [c.claimId] : [])),
  );
  const conflicts = conflictViews(conflictDocs, claims, timezone);
  const detail = assignmentDetail(doc, { documents, analysis, plan, conflicts });
  return (
    <AssignmentDetailView
      key={detail.id}
      initial={detail}
      course={courses.find((c) => c.id === detail.courseId)}
      basePath="/app"
      now={now}
      timezone={timezone}
      demo={false}
      history={historyEntries(versions, new Date(now), timezone)}
    />
  );
}

export default function Page({ params }: PageProps<"/app/assignments/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <AssignmentDetailPage params={params} />
    </Suspense>
  );
}
