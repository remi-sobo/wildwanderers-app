import { describe, expect, it } from "vitest";
import { hasWaiverText, holdsOn, isWaiverReady, type WaiverForm } from "./waiver";

const form: WaiverForm = { id: "f", title: "T", body: "1. Real words.", version: 1, valid_through: "2026-12-31", is_active: true };

describe("waiver rules", () => {
  it("does not take placeholder text, a blank, or nothing as a waiver", () => {
    expect(hasWaiverText("[PLACEHOLDER: not written yet.]")).toBe(false);
    expect(hasWaiverText("I agree to [the terms].")).toBe(false);
    expect(hasWaiverText("  ")).toBe(false);
    expect(hasWaiverText(null)).toBe(false);
    expect(hasWaiverText("1. Real words.")).toBe(true);
  });

  it("holds through its last Pacific day, and not the next", () => {
    expect(holdsOn("2026-12-31", "2027-01-01T07:00:00Z")).toBe(true); // 11pm Dec 31 Pacific
    expect(holdsOn("2026-12-31", "2027-01-03T16:00:00Z")).toBe(false);
    expect(holdsOn(null, "2030-01-01T00:00:00Z")).toBe(true);
  });

  it("is ready only when active, written and in date for that day", () => {
    expect(isWaiverReady(form, "2026-12-20T16:00:00Z")).toBe(true);
    expect(isWaiverReady(form, "2027-01-03T16:00:00Z")).toBe(false);
    expect(isWaiverReady({ ...form, is_active: false }, "2026-12-20T16:00:00Z")).toBe(false);
    expect(isWaiverReady(null, "2026-12-20T16:00:00Z")).toBe(false);
  });
});
