import { describe, expect, it } from "vitest";
import { fitsSeries, isSeries, nextOpenDate, SERIES } from "./series";

describe("pop-up groups", () => {
  it("knows its own keys and nothing else", () => {
    expect(isSeries("kids_3to5")).toBe(true);
    expect(isSeries("library")).toBe(false);
    expect(isSeries(undefined)).toBe(false);
  });

  it("leaves the K to 2nd end time blank until a length is set", () => {
    expect(SERIES.kids_k2.end).toBeNull();
  });
});

describe("fitsSeries", () => {
  it("puts each age with its group", () => {
    expect([2, 3, 5, 6].map((a) => fitsSeries(a, "kids_3to5"))).toEqual([false, true, true, false]);
    expect([4, 5, 8, 9].map((a) => fitsSeries(a, "kids_k2"))).toEqual([false, true, true, false]);
    expect([9, 10, 17].map((a) => fitsSeries(a, "popup_sunday"))).toEqual([false, true, true]);
  });

  it("keeps adults on Sunday only", () => {
    expect(fitsSeries(null, "popup_sunday")).toBe(true);
    expect(fitsSeries(null, "kids_3to5")).toBe(false);
  });
});

describe("nextOpenDate", () => {
  // Monday, January 4, 2027, noon Pacific.
  const now = new Date("2027-01-04T20:00:00Z");

  it("lands on the group's usual weekday", () => {
    expect(nextOpenDate("kids_3to5", [], now)).toBe("2027-01-07"); // Thursday
    expect(nextOpenDate("kids_k2", [], now)).toBe("2027-01-09"); // Saturday
    expect(nextOpenDate("popup_sunday", [], now)).toBe("2027-01-10");
  });

  it("skips weeks that already have a day", () => {
    expect(nextOpenDate("kids_3to5", ["2027-01-07T19:00:00Z", "2027-01-14T19:00:00Z"], now)).toBe("2027-01-21");
  });

  it("offers today when today is the day", () => {
    expect(nextOpenDate("kids_3to5", [], new Date("2027-01-07T16:00:00Z"))).toBe("2027-01-07");
  });

  it("uses the Pacific date late in the evening, not the UTC one", () => {
    // Wednesday 9pm Pacific is already Thursday in UTC.
    expect(nextOpenDate("kids_3to5", [], new Date("2027-01-07T05:00:00Z"))).toBe("2027-01-07");
    // Thursday 9pm Pacific is Friday in UTC, still Thursday there.
    expect(nextOpenDate("kids_3to5", [], new Date("2027-01-08T05:00:00Z"))).toBe("2027-01-07");
  });
});
