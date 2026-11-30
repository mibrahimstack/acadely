import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AssignmentDetailView } from "@/features/assignments/detail/assignment-detail-view";
import { getDemoContext } from "@/features/demo/demo-context";
import { demoAssignmentTitles } from "@/features/demo/demo-data";
import { DetailSkeleton } from "@/features/workspace/skeletons";

/** Demo ids are fixed, so every valid page's shell is prerendered at build time. */
export function generateStaticParams() {
  return [...demoAssignmentTitles.keys()].map((id) => ({ id }));
}

export async function generateMetadata({
  params,
}: PageProps<"/demo/assignments/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: demoAssignmentTitles.get(id) ?? "Assignment not found" };
}

/**
 * With Cache Components + Partial Prefetching, params are read inside <Suspense> so an
 * unlisted id can be served the prerendered shell immediately. A consequence documented by
 * Next.js: an unknown id renders the not-found UI with status 200 and a noindex tag, because
 * the response has already started. API routes return real 404 statuses.
 */
async function DemoAssignmentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!demoAssignmentTitles.has(id)) notFound();
  const { workspace, now, timezone } = await getDemoContext();
  const assignment = workspace.assignments.find((a) => a.id === id);
  if (!assignment) notFound();
  return (
    <AssignmentDetailView
      key={assignment.id}
      initial={assignment}
      course={workspace.courses.find((c) => c.id === assignment.courseId)}
      basePath="/demo"
      now={now}
      timezone={timezone}
      demo
    />
  );
}

export default function DemoAssignmentPage({ params }: PageProps<"/demo/assignments/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <DemoAssignmentDetail params={params} />
    </Suspense>
  );
}
