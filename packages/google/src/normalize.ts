import type { ClassroomCourse } from "./classroom";

/**
 * Classroom course → the provider-neutral shape stored by @acadely/database.
 * Values are copied as given; absent fields stay null (nothing is inferred).
 */
export interface NormalizedCourseRecord {
  providerCourseId: string;
  name: string;
  section: string | null;
  description: string | null;
  room: string | null;
  courseState: string | null;
  sourceUrl: string | null;
  providerUpdatedAt: string | null;
  raw: Record<string, unknown>;
}

export function normalizeCourse(c: ClassroomCourse): NormalizedCourseRecord {
  return {
    providerCourseId: c.id,
    name: c.name,
    section: c.section ?? null,
    description: c.description ?? c.descriptionHeading ?? null,
    room: c.room ?? null,
    courseState: c.courseState ?? null,
    sourceUrl: c.alternateLink ?? null,
    providerUpdatedAt: c.updateTime ?? null,
    raw: { ...c },
  };
}
