/**
 * OAuth scopes, verified against the Classroom REST reference (docs/google-integration.md §2).
 * Read-only, student-level. No teacher or admin scopes are ever requested.
 */
const P = "https://www.googleapis.com/auth/";

export const SIGN_IN_SCOPES = ["openid", "email", "profile"] as const;

export const CLASSROOM_SCOPES = {
  courses: `${P}classroom.courses.readonly`, // courses.list
  coursework: `${P}classroom.coursework.me.readonly`, // courseWork.list, studentSubmissions.list
  materials: `${P}classroom.courseworkmaterials.readonly`, // courseWorkMaterials.list
  announcements: `${P}classroom.announcements.readonly`, // announcements.list
} as const;

export type ClassroomCapability = keyof typeof CLASSROOM_SCOPES;

/** Scopes requested at sign-in. Gmail and Drive are separate, incremental requests (later phases). */
export const SIGN_IN_REQUEST_SCOPES: readonly string[] = [
  ...SIGN_IN_SCOPES,
  ...Object.values(CLASSROOM_SCOPES),
];

/** Google returns granted scopes space-separated. "email"/"profile" come back as full URLs. */
export function parseGrantedScopes(scope: string | null | undefined): string[] {
  return [...new Set((scope ?? "").split(/\s+/).filter(Boolean))].sort();
}

/**
 * Equivalent scope names Google may return instead of the one requested.
 * Observed in the first real sign-in (2026-11-30): requesting `classroom.coursework.me.readonly`
 * and granting it returned `classroom.student-submissions.me.readonly` (its older name) in
 * the token response's `scope` field. Both grant the same access.
 */
const SCOPE_ALIASES: Partial<Record<ClassroomCapability, readonly string[]>> = {
  coursework: [`${P}classroom.student-submissions.me.readonly`],
};

/**
 * Which Classroom features the student actually granted. Users can untick scopes on the
 * consent screen (granular consent), so this is computed from what Google returned,
 * never from what was requested.
 */
export function classroomCapabilities(
  granted: readonly string[],
): Record<ClassroomCapability, boolean> {
  const set = new Set(granted);
  const has = (cap: ClassroomCapability) =>
    set.has(CLASSROOM_SCOPES[cap]) || (SCOPE_ALIASES[cap] ?? []).some((alias) => set.has(alias));
  return {
    courses: has("courses"),
    coursework: has("coursework"),
    materials: has("materials"),
    announcements: has("announcements"),
  };
}
