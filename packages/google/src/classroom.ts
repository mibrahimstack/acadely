import { categorizeStatus, GoogleApiError } from "./errors";

/**
 * Minimal read-only Google Classroom REST client (v1). Only methods a student needs.
 * Raw resources are returned verbatim (`raw`) so no source information is lost.
 */

const BASE = "https://classroom.googleapis.com/v1";
const PAGE_SIZE = 100;
const MAX_PAGES = 50; // safety stop: 5,000 items per listing
const TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;

/** Fields we rely on. Classroom returns more; everything is kept in `raw`. */
export interface ClassroomCourse {
  id: string;
  name: string;
  section?: string;
  descriptionHeading?: string;
  description?: string;
  room?: string;
  ownerId?: string;
  courseState?: "ACTIVE" | "ARCHIVED" | "PROVISIONED" | "DECLINED" | "SUSPENDED";
  alternateLink?: string;
  updateTime?: string;
  [key: string]: unknown;
}

export interface ClassroomDate {
  year: number;
  month: number;
  day: number;
}
export interface ClassroomTimeOfDay {
  hours?: number;
  minutes?: number;
  seconds?: number;
}

export interface ClassroomCourseWork {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  state?: "PUBLISHED" | "DRAFT" | "DELETED";
  alternateLink?: string;
  creationTime?: string;
  updateTime?: string;
  /** UTC (Classroom reference). */
  dueDate?: ClassroomDate;
  /** UTC (Classroom reference). */
  dueTime?: ClassroomTimeOfDay;
  maxPoints?: number;
  workType?: string;
  materials?: unknown[];
  [key: string]: unknown;
}

/** courseWorkMaterials resource (Classroom "Material" posts: readings, slides, links). */
export interface ClassroomCourseWorkMaterial {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  materials?: unknown[];
  state?: "PUBLISHED" | "DRAFT" | "DELETED";
  alternateLink?: string;
  creationTime?: string;
  updateTime?: string;
  topicId?: string;
  [key: string]: unknown;
}

/** announcements resource (instructor posts to the class stream). */
export interface ClassroomAnnouncement {
  id: string;
  courseId: string;
  text?: string;
  materials?: unknown[];
  state?: "PUBLISHED" | "DRAFT" | "DELETED";
  alternateLink?: string;
  creationTime?: string;
  updateTime?: string;
  [key: string]: unknown;
}

export type SubmissionState = "NEW" | "CREATED" | "TURNED_IN" | "RETURNED" | "RECLAIMED_BY_STUDENT";

/** studentSubmissions resource (fields Acadely uses; the rest stays in the raw payload). */
export interface ClassroomSubmission {
  id: string;
  courseId: string;
  courseWorkId: string;
  state?: SubmissionState;
  late?: boolean;
  assignedGrade?: number;
  updateTime?: string;
  alternateLink?: string;
  [key: string]: unknown;
}

export interface ClassroomClientOptions {
  accessToken: string;
  fetch?: typeof fetch;
  /** Injected for tests; defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
}

export class ClassroomClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: ClassroomClientOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Courses the student is enrolled in (studentId=me). */
  listCourses(courseStates: string[] = ["ACTIVE"]): Promise<ClassroomCourse[]> {
    const params = new URLSearchParams({ studentId: "me" });
    for (const s of courseStates) params.append("courseStates", s);
    return this.listAll<ClassroomCourse>("/courses", params, "courses");
  }

  /** Published coursework of one course (students can only see PUBLISHED; that's also the API default). */
  listCourseWork(courseId: string): Promise<ClassroomCourseWork[]> {
    return this.listAll<ClassroomCourseWork>(
      `/courses/${encodeURIComponent(courseId)}/courseWork`,
      new URLSearchParams(),
      "courseWork",
    );
  }

  /** Published course materials of one course (students only see PUBLISHED). */
  listCourseWorkMaterials(courseId: string): Promise<ClassroomCourseWorkMaterial[]> {
    return this.listAll<ClassroomCourseWorkMaterial>(
      `/courses/${encodeURIComponent(courseId)}/courseWorkMaterials`,
      new URLSearchParams(),
      "courseWorkMaterial",
    );
  }

  /** Published announcements of one course (students only see PUBLISHED). */
  listAnnouncements(courseId: string): Promise<ClassroomAnnouncement[]> {
    return this.listAll<ClassroomAnnouncement>(
      `/courses/${encodeURIComponent(courseId)}/announcements`,
      new URLSearchParams(),
      "announcements",
    );
  }

  /**
   * The requesting student's own submissions for all coursework in a course, in one call
   * (courseWorkId "-" and userId "me", per the studentSubmissions.list reference).
   */
  listMySubmissions(courseId: string): Promise<ClassroomSubmission[]> {
    return this.listAll<ClassroomSubmission>(
      `/courses/${encodeURIComponent(courseId)}/courseWork/-/studentSubmissions`,
      new URLSearchParams({ userId: "me" }),
      "studentSubmissions",
    );
  }

  private async listAll<T>(path: string, params: URLSearchParams, key: string): Promise<T[]> {
    const items: T[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const p = new URLSearchParams(params);
      p.set("pageSize", String(PAGE_SIZE));
      if (pageToken) p.set("pageToken", pageToken);
      const body = (await this.get(`${path}?${p.toString()}`)) as Record<string, unknown>;
      items.push(...((body[key] as T[] | undefined) ?? []));
      pageToken =
        typeof body.nextPageToken === "string" && body.nextPageToken
          ? body.nextPageToken
          : undefined;
      if (!pageToken) return items;
    }
    // A partial listing must never be treated as complete (it would mark items "removed").
    throw new GoogleApiError("invalid_request", `Listing ${path} exceeded ${MAX_PAGES} pages`);
  }

  private async get(pathAndQuery: string): Promise<unknown> {
    let lastError: GoogleApiError | undefined;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${BASE}${pathAndQuery}`, {
          headers: { Authorization: `Bearer ${this.opts.accessToken}`, Accept: "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        lastError = new GoogleApiError("network", "Couldn't reach Google Classroom");
        await this.backoff(attempt, null);
        continue;
      }
      if (res.ok) return res.json();

      const reason = await readReason(res);
      const error = new GoogleApiError(
        categorizeStatus(res.status),
        `Classroom API returned ${res.status}`,
        res.status,
        reason,
      );
      if (!error.retryable) throw error;
      lastError = error;
      await this.backoff(attempt, res.headers.get("retry-after"));
    }
    throw lastError ?? new GoogleApiError("unavailable", "Classroom request failed");
  }

  private async backoff(attempt: number, retryAfter: string | null): Promise<void> {
    if (attempt >= MAX_ATTEMPTS) return;
    const fromHeader = retryAfter ? Number(retryAfter) * 1000 : NaN;
    const exponential = 500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
    await this.sleep(Number.isFinite(fromHeader) ? Math.min(fromHeader, 30_000) : exponential);
  }
}

/** Google's machine-readable error reason, e.g. "SERVICE_DISABLED". Body text is not kept. */
export async function readReason(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as {
      error?: { status?: string; details?: { reason?: string }[] };
    };
    return body.error?.details?.find((d) => d.reason)?.reason ?? body.error?.status ?? null;
  } catch {
    return null;
  }
}
