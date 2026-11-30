import type { AssignmentSummary } from "@acadely/shared-types";
import { deadlineState, isOpen } from "@/lib/time/deadline";
import { compareByDue, isActive, needsReview } from "./labels";

export type StatusFilter = "active" | "review" | "done" | "all";
export type DueFilter = "any" | "overdue" | "week" | "none";
export type SortKey = "due" | "updated" | "title";

export interface AssignmentFilters {
  q: string;
  course: string; // course id or "all"
  status: StatusFilter;
  due: DueFilter;
  sort: SortKey;
}

export const defaultFilters: AssignmentFilters = {
  q: "",
  course: "all",
  status: "active",
  due: "any",
  sort: "due",
};

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Parses untrusted URL params; unknown values fall back to defaults. */
export function parseFilters(params: URLSearchParams): AssignmentFilters {
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    course: params.get("course") ?? "all",
    status: pick(params.get("status"), ["active", "review", "done", "all"], defaultFilters.status),
    due: pick(params.get("due"), ["any", "overdue", "week", "none"], defaultFilters.due),
    sort: pick(params.get("sort"), ["due", "updated", "title"], defaultFilters.sort),
  };
}

export function filtersToParams(f: AssignmentFilters): URLSearchParams {
  const p = new URLSearchParams();
  for (const key of Object.keys(defaultFilters) as (keyof AssignmentFilters)[]) {
    if (f[key] !== defaultFilters[key]) p.set(key, f[key]);
  }
  return p;
}

export function applyFilters(
  items: AssignmentSummary[],
  f: AssignmentFilters,
  now: Date,
  tz: string,
  courseNames: Map<string, string>,
): AssignmentSummary[] {
  const q = f.q.trim().toLowerCase();
  const out = items.filter((a) => {
    if (f.course !== "all" && a.courseId !== f.course) return false;
    if (f.status === "active" && !isActive(a)) return false;
    if (f.status === "review" && !needsReview(a)) return false;
    if (f.status === "done" && isOpen(a.status)) return false;
    const state = deadlineState(a.due, now, tz);
    if (f.due === "overdue" && !(state === "overdue" && isActive(a))) return false;
    if (f.due === "week" && !(state === "due_today" || state === "due_soon")) return false;
    if (f.due === "none" && a.due !== null) return false;
    if (q) {
      const hay = `${a.title} ${courseNames.get(a.courseId) ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (f.sort === "due") return out.sort(compareByDue(tz));
  if (f.sort === "updated") {
    return out.sort((a, b) => b.source.providerUpdatedAt.localeCompare(a.source.providerUpdatedAt));
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}
