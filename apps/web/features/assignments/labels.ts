import type {
  AssignmentDetail,
  AssignmentStatus,
  AssignmentSummary,
  RequirementType,
  VerificationStatus,
} from "@acadely/shared-types";
import { deadlineState, dueCalendarDate, isOpen } from "@/lib/time/deadline";

export const statusLabel: Record<AssignmentStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed_by_student: "Completed",
  turned_in: "Turned in",
  returned: "Returned",
};

export const verificationLabel: Record<VerificationStatus, string> = {
  pending: "Analysis pending",
  analyzed: "Verified",
  needs_clarification: "Needs clarification",
  conflict: "Conflicting sources",
  no_instructions: "No instructions to read",
  validation_failed: "Validation failed",
};

export const verificationHelp: Record<VerificationStatus, string> = {
  pending: "Acadely hasn't analyzed this assignment yet.",
  analyzed: "Every extracted requirement quotes its source, and validation passed.",
  needs_clarification:
    "Some instructions are ambiguous. Acadely won't pick an interpretation for you.",
  conflict: "Two sources disagree. Choose which one is right.",
  no_instructions:
    "There was no text to analyze: no description, and no file Acadely could read. Add the file yourself to analyze it.",
  validation_failed:
    "Some information couldn't be verified (for example, an unreadable attachment).",
};

export const requirementTypeLabel: Record<RequirementType, string> = {
  deliverable: "Deliverable",
  format: "Format",
  constraint: "Constraint",
  grading_criterion: "Grading",
  deadline: "Deadline",
  language: "Language",
  resource: "Resource",
  other: "Other",
};

export function needsReview(a: AssignmentSummary): boolean {
  return (
    a.sourceStatus === "available" &&
    (a.verificationStatus === "needs_clarification" ||
      a.verificationStatus === "conflict" ||
      a.verificationStatus === "no_instructions" ||
      a.verificationStatus === "validation_failed")
  );
}

/** Whether there is any text an analysis could read: a description or a readable uploaded file. */
export function hasReadableInstructions(
  a: Pick<AssignmentDetail, "originalDescription" | "attachments">,
): boolean {
  return (
    !!a.originalDescription?.trim() || a.attachments.some((f) => f.processingStatus === "processed")
  );
}

/** Open, still-available work. Removed coursework and submitted work are excluded. */
export function isActive(a: AssignmentSummary): boolean {
  return a.sourceStatus === "available" && isOpen(a.status);
}

export function isOverdue(a: AssignmentSummary, now: Date, tz: string): boolean {
  return isActive(a) && deadlineState(a.due, now, tz) === "overdue";
}

/** Earliest deadline first; work without a deadline goes last (it isn't given one). */
export function compareByDue(tz: string) {
  return (a: AssignmentSummary, b: AssignmentSummary): number => {
    if (!a.due && !b.due) return a.title.localeCompare(b.title);
    if (!a.due) return 1;
    if (!b.due) return -1;
    const ka = a.due.instant ?? `${dueCalendarDate(a.due, tz)}T23:59:59.999Z`;
    const kb = b.due.instant ?? `${dueCalendarDate(b.due, tz)}T23:59:59.999Z`;
    return ka.localeCompare(kb);
  };
}
