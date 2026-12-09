import { describe, expect, it } from "vitest";
import {
  normalizeAnnouncement,
  normalizeCourseWork,
  normalizeCourseWorkMaterial,
  normalizeDue,
  submissionStatus,
} from "./normalize-coursework";

describe("normalizeDue (Classroom dueDate/dueTime are UTC)", () => {
  it("combines date and time into a UTC instant", () => {
    expect(normalizeDue({ year: 2026, month: 12, day: 4 }, { hours: 23, minutes: 59 })).toEqual({
      date: "2026-12-04",
      time: "23:59:00",
      timezone: "UTC",
      instant: "2026-12-04T23:59:00Z",
      origin: "classroom_structured",
    });
  });

  it("returns null when there's no due date (never estimated)", () => {
    expect(normalizeDue(undefined, undefined)).toBeNull();
  });

  it("keeps a date without a time as date-only (no invented 23:59)", () => {
    expect(normalizeDue({ year: 2026, month: 3, day: 1 }, undefined)).toMatchObject({
      date: "2026-03-01",
      time: null,
      instant: null,
    });
  });

  it("reads omitted TimeOfDay fields as zero (protobuf JSON), so {} is midnight", () => {
    expect(normalizeDue({ year: 2026, month: 1, day: 5 }, {})?.instant).toBe(
      "2026-01-05T00:00:00Z",
    );
    expect(normalizeDue({ year: 2026, month: 1, day: 5 }, { hours: 9 })?.time).toBe("09:00:00");
  });

  it("rejects impossible dates instead of correcting them", () => {
    expect(normalizeDue({ year: 2026, month: 2, day: 30 }, { hours: 10 })).toBeNull();
    expect(normalizeDue({ year: 2026, month: 2, day: 1 }, { hours: 25 })).toBeNull();
  });

  it("handles leap days", () => {
    expect(normalizeDue({ year: 2028, month: 2, day: 29 }, undefined)?.date).toBe("2028-02-29");
  });
});

describe("normalizeCourseWork", () => {
  it("copies fields as given and summarizes attachments", () => {
    const n = normalizeCourseWork({
      id: "cw1",
      courseId: "c1",
      title: "Lab 4",
      description: "Implement a scheduler.",
      alternateLink: "https://classroom.google.com/c/c1/a/cw1",
      creationTime: "2026-11-20T10:00:00Z",
      updateTime: "2026-11-21T10:00:00Z",
      workType: "ASSIGNMENT",
      maxPoints: 25,
      state: "PUBLISHED",
      dueDate: { year: 2026, month: 12, day: 4 },
      dueTime: { hours: 17 },
      materials: [
        {
          driveFile: {
            driveFile: {
              id: "d1",
              title: "spec.pdf",
              alternateLink: "https://drive.google.com/d1",
            },
            shareMode: "VIEW",
          },
        },
        { youtubeVideo: { id: "y1", title: "Lecture", alternateLink: "https://youtu.be/y1" } },
        { link: { url: "https://example.edu/rubric", title: "Rubric" } },
        { form: { formUrl: "https://forms.gle/x", title: "Quiz" } },
        { notebook: {} },
      ],
    });
    expect(n.due?.instant).toBe("2026-12-04T17:00:00Z");
    expect(n.maxPoints).toBe(25);
    expect(n.materials.map((m) => [m.kind, m.title])).toEqual([
      ["drive", "spec.pdf"],
      ["youtube", "Lecture"],
      ["link", "Rubric"],
      ["form", "Quiz"],
      ["other", null],
    ]);
    expect(n.raw.id).toBe("cw1");
  });

  it("treats zero or missing points as ungraded and an empty description as absent", () => {
    const n = normalizeCourseWork({
      id: "x",
      courseId: "c",
      title: "T",
      description: "",
      maxPoints: 0,
    });
    expect(n.maxPoints).toBeNull();
    expect(n.description).toBeNull();
    expect(n.due).toBeNull();
    expect(n.materials).toEqual([]);
  });
});

describe("submissionStatus", () => {
  it("only reports what Classroom is authoritative about", () => {
    expect(submissionStatus("TURNED_IN")).toBe("turned_in");
    expect(submissionStatus("RETURNED")).toBe("returned");
    for (const s of ["NEW", "CREATED", "RECLAIMED_BY_STUDENT", undefined] as const)
      expect(submissionStatus(s)).toBeNull();
  });
});

describe("course posts", () => {
  it("keeps a material's title and description exactly and lists its files", () => {
    const n = normalizeCourseWorkMaterial({
      id: "m1",
      courseId: "c1",
      title: "Week 3 slides",
      description: "Read chapter 4 before the lab.\n\nSlides attached.",
      materials: [
        { driveFile: { driveFile: { id: "f1", title: "week3.pdf", alternateLink: "u" } } },
      ],
      alternateLink: "https://classroom.google.com/m1",
      creationTime: "2026-12-01T09:00:00Z",
      updateTime: "2026-12-02T09:00:00Z",
    });
    expect(n).toMatchObject({
      kind: "material",
      title: "Week 3 slides",
      text: "Read chapter 4 before the lab.\n\nSlides attached.",
      providerUpdatedAt: "2026-12-02T09:00:00Z",
    });
    expect(n.materials).toEqual([{ kind: "drive", id: "f1", title: "week3.pdf", url: "u" }]);
  });

  it("gives announcements no title and treats blank text as missing", () => {
    expect(normalizeAnnouncement({ id: "a1", courseId: "c1", text: "  " })).toMatchObject({
      kind: "announcement",
      title: null,
      text: null,
      sourceUrl: null,
    });
  });
});
