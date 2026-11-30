import "server-only";
import type { CourseDoc, PublicConnectedAccount, SyncRunDoc, UserDoc } from "@acadely/database";
import { classroomCapabilities } from "@acadely/google";

/**
 * Database documents → response shapes. Every API response goes through these so no
 * internal field (token material, raw payloads, other users' ids) can leak by accident.
 */

export function userView(u: UserDoc) {
  return {
    id: u._id.toHexString(),
    name: u.name,
    email: u.email,
    image: u.profileImage,
    timezone: u.timezone,
    preferences: u.preferences,
  };
}

export function connectionView(a: PublicConnectedAccount | null) {
  if (!a) return null;
  return {
    provider: a.provider,
    email: a.email,
    status: a.connectionStatus,
    capabilities: classroomCapabilities(a.grantedScopes),
    grantedScopes: a.grantedScopes,
    lastErrorCategory: a.lastErrorCategory,
    connectedAt: a.connectedAt.toISOString(),
  };
}

export type ConnectionView = NonNullable<ReturnType<typeof connectionView>>;

export function courseView(c: CourseDoc) {
  return {
    id: c._id.toHexString(),
    name: c.name,
    section: c.section,
    room: c.room,
    description: c.description,
    sourceUrl: c.sourceUrl,
    sourceStatus: c.sourceStatus,
    lastSyncedAt: c.lastSyncedAt.toISOString(),
  };
}

export type CourseView = ReturnType<typeof courseView>;

export function syncRunView(r: SyncRunDoc | null) {
  if (!r) return null;
  return {
    status: r.status,
    trigger: r.trigger,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    scope: r.scope,
    counts: r.counts,
    errorCategory: r.errorCategory,
    coursesFailed: r.courseErrors?.length ?? 0,
  };
}

export type SyncRunView = NonNullable<ReturnType<typeof syncRunView>>;
