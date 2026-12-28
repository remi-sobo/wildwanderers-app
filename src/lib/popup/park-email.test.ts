import { describe, expect, it } from "vitest";
import { findPlaceholder } from "@/lib/messaging/zone-time";
import { namesThePark, parkDraft, parkEmailProblem } from "./park-email";

const day = {
  series: "kids_3to5" as const,
  starts_at: "2027-01-07T19:00:00Z",
  ends_at: "2027-01-07T19:30:00Z",
  location: "Test Park, by the big oak",
};

describe("parkDraft", () => {
  it("says the group, the Pacific day and time, and the park", () => {
    const { subject, body } = parkDraft(day, "Test Org");
    expect(subject).toBe("Kids 3 to 5: the park for Thursday, January 7");
    expect(body).toContain("Our ages 3 to 5 group meets Thursday, January 7, 11:00 AM to 11:30 AM.");
    expect(body).toContain("The park: Test Park, by the big oak");
    expect(body.endsWith("Test Org")).toBe(true);
  });

  it("gives only the start when no end is set", () => {
    const { body } = parkDraft({ ...day, series: "kids_k2", ends_at: null }, "Test Org");
    expect(body).toContain("Our K to 2nd group meets Thursday, January 7, 11:00 AM.");
  });

  it("leaves what to bring as a blank, so it cannot send until filled", () => {
    expect(findPlaceholder(parkDraft(day, "Test Org").body)).toBe("[what to bring]");
  });
});

describe("namesThePark", () => {
  it("notices a park that changed after the draft was written", () => {
    const { body } = parkDraft(day, "Test Org");
    expect(namesThePark(body, "test park, by the big oak ")).toBe(true);
    expect(namesThePark(body, "Another Park")).toBe(false);
    expect(namesThePark(body, null)).toBe(false);
  });
});

describe("parkEmailProblem", () => {
  const { body } = parkDraft(day, "Test Org");
  const before = new Date("2027-01-05T00:00:00Z");
  it("lets a current email go to the day's own group", () => {
    expect(parkEmailProblem(body, day, true, before)).toBeNull();
  });
  it("holds it when the park moved, the day passed, or the day was removed", () => {
    expect(parkEmailProblem(body, { ...day, location: "Other Park" }, true, before)).toMatch(/park/);
    expect(parkEmailProblem(body, day, true, new Date("2027-01-08T00:00:00Z"))).toMatch(/over/);
    expect(parkEmailProblem(body, null, false, before)).toMatch(/button/);
  });
  it("holds it when some people would get no button", () => {
    expect(parkEmailProblem(body, day, false, before)).toMatch(/button/);
  });
  it("leaves every other email alone", () => {
    expect(parkEmailProblem("Hello all", null, false, before)).toBeNull();
  });
});
