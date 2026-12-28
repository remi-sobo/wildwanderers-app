import { describe, expect, it } from "vitest";
import { signUnsubscribeToken } from "@/lib/messaging/unsubscribe-token";
import { carriesRsvp, countRsvps, rsvpLabel } from "./rsvp";
import { readRsvpToken, signRsvpToken } from "./rsvp-token";

const claim = { dayId: "d0000000-0000-0000-0000-0000000000a1", subscriberId: "50000000-0000-0000-0000-0000000000a1" };

describe("RSVP link", () => {
  it("round-trips", () => {
    expect(readRsvpToken(signRsvpToken(claim, "s"), "s")).toEqual(claim);
  });

  it("refuses another secret, a changed family, and junk", () => {
    const token = signRsvpToken(claim, "s");
    expect(readRsvpToken(token, "other")).toBeNull();
    expect(readRsvpToken(token, "")).toBeNull();
    const swapped = Buffer.from(`${claim.dayId}:50000000-0000-0000-0000-0000000000b2`).toString("base64url");
    expect(readRsvpToken(`${swapped}.${token.split(".")[1]}`, "s")).toBeNull();
    expect(readRsvpToken("test", "s")).toBeNull();
    expect(readRsvpToken("a.b.c", "s")).toBeNull();
  });

  it("an unsubscribe link cannot answer, even with the same secret", () => {
    expect(readRsvpToken(signUnsubscribeToken({ orgId: "o", email: "a@test.com", messageId: null }, "s"), "s")).toBeNull();
  });
});

describe("carriesRsvp", () => {
  it("only on a kids day, to that group or picked people", () => {
    expect(carriesRsvp("kids_3to5", "kids_3to5")).toBe(true);
    expect(carriesRsvp("custom", "kids_3to5")).toBe(true);
    expect(carriesRsvp("kids_k2", "kids_3to5")).toBe(false);
    expect(carriesRsvp("popup_list", "popup_sunday")).toBe(false);
    expect(carriesRsvp("kids_3to5", null)).toBe(false);
  });
});

describe("counts", () => {
  it("adds up only the families coming", () => {
    const n = countRsvps([
      { status: "going", kids_count: 2 },
      { status: "going", kids_count: 1 },
      { status: "not_going", kids_count: 0 },
    ]);
    expect(rsvpLabel(n)).toBe("2 families, 3 kids coming");
    expect(rsvpLabel(countRsvps([{ status: "going", kids_count: 1 }]))).toBe("1 family, 1 kid coming");
    expect(rsvpLabel(countRsvps([]))).toBe("No answers yet");
  });
});
