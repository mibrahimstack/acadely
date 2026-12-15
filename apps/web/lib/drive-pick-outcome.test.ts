import { describe, expect, it } from "vitest";
import { describeOutcome, outcomeFromQuery, outcomeToQuery } from "./drive-pick-outcome";

const parse = (q: string) => outcomeFromQuery(new URLSearchParams(q));

describe("Drive pick outcome", () => {
  it("survives the trip through the query string", () => {
    const counts = { added: 2, noAccess: 1 };
    expect(parse(outcomeToQuery(counts))).toEqual(counts);
    const error = { error: "cancelled" as const };
    expect(parse(outcomeToQuery(error))).toEqual(error);
  });

  it("ignores pages not reached from the picker, unknown codes and bad counts", () => {
    expect(parse("")).toBeNull();
    expect(parse("drive=<b>hi</b>")).toBeNull();
    expect(parse("drive=toString")).toBeNull();
    expect(parse("drive=done&added=-4&limit=x")).toEqual({});
  });

  it("says what was added, and never claims success when nothing was", () => {
    expect(describeOutcome({ added: 1, tooLarge: 1 })).toMatchObject({
      ok: true,
      title: "Added 1 file from Google Drive",
    });
    expect(describeOutcome({ noAccess: 1 }).ok).toBe(false);
    expect(describeOutcome({})).toMatchObject({ ok: false, lines: ["No file was chosen."] });
  });
});
