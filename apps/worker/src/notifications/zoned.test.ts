import { describe, expect, it } from "vitest";
import { addDays, calendarDateIn, localHour, startOfDay } from "./zoned";

const iso = (d: Date) => d.toISOString();

describe("startOfDay", () => {
  it("DST start in New York: the day before begins at 05:00Z, the day after at 04:00Z", () => {
    // US DST starts 2027-03-14 at 02:00 local; midnight itself is still EST (−05).
    expect(iso(startOfDay("2027-03-14", "America/New_York"))).toBe("2027-03-14T05:00:00.000Z");
    expect(iso(startOfDay("2027-03-15", "America/New_York"))).toBe("2027-03-15T04:00:00.000Z");
  });

  it("DST end in New York", () => {
    expect(iso(startOfDay("2027-11-07", "America/New_York"))).toBe("2027-11-07T04:00:00.000Z");
    expect(iso(startOfDay("2027-11-08", "America/New_York"))).toBe("2027-11-08T05:00:00.000Z");
  });

  it("a day whose midnight doesn't exist starts at 01:00 local (Santiago, DST start)", () => {
    // Chile moves 24:00 → 01:00; the 5 September 2027 local day starts at 01:00 (−03).
    const start = startOfDay("2027-09-05", "America/Santiago");
    expect(iso(start)).toBe("2027-09-05T04:00:00.000Z");
    expect(localHour(start, "America/Santiago")).toBe(1);
  });

  it.each([
    ["America/Santiago", "2027-09-05"],
    ["America/Havana", "2027-03-14"],
    ["Asia/Beirut", "2027-03-28"],
    ["Atlantic/Azores", "2027-03-28"],
    ["America/New_York", "2027-11-07"],
    ["Pacific/Kiritimati", "2027-01-10"],
    ["Pacific/Pago_Pago", "2027-01-10"],
    ["Asia/Kolkata", "2027-06-01"],
    ["Asia/Kathmandu", "2027-06-01"],
    ["UTC", "2028-02-29"],
  ])("is the first minute of the day in %s on %s", (tz, date) => {
    const start = startOfDay(date, tz);
    expect(calendarDateIn(start, tz)).toBe(date);
    expect(calendarDateIn(new Date(start.getTime() - 60_000), tz)).toBe(addDays(date, -1));
  });

  it("across the date line, the same calendar day starts 25 hours apart", () => {
    // Kiritimati is UTC+14, Pago Pago UTC−11.
    const east = startOfDay("2027-01-10", "Pacific/Kiritimati");
    const west = startOfDay("2027-01-10", "Pacific/Pago_Pago");
    expect(iso(east)).toBe("2027-01-09T10:00:00.000Z");
    expect(iso(west)).toBe("2027-01-10T11:00:00.000Z");
    expect(west.getTime() - east.getTime()).toBe(25 * 3_600_000);
  });
});

describe("calendar helpers", () => {
  it("one instant is a different date on each side of the date line", () => {
    const t = new Date("2027-01-10T04:59:00Z");
    expect(calendarDateIn(t, "Pacific/Kiritimati")).toBe("2027-01-10");
    expect(calendarDateIn(t, "Pacific/Pago_Pago")).toBe("2027-01-09");
  });
  it("adds days across month, year and leap-day boundaries", () => {
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
});
