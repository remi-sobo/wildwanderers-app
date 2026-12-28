import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkSchedule, isQuietHours } from "./quiet-hours";
import { countPlan, parseAllowlist, planRecipients, TEST_MODE_HOLD, type Contact } from "./recipients";
import { baseUrl, renderEmail, siteLabel } from "./render";
import { statusesReplacedBy, statusForEvent, verifyResendSignature } from "./resend-webhook";
import { readUnsubscribeToken, signUnsubscribeToken } from "./unsubscribe-token";
import { dateToZonedInput, findPlaceholder, formatInZone, zonedInputToDate } from "./zone-time";

const sub = (id: string, email: string): Contact => ({ type: "subscriber", id, email });

describe("planRecipients", () => {
  it("drops anyone unsubscribed, whatever the casing", () => {
    const plan = planRecipients([sub("1", "Stay@Test.com"), sub("2", "Gone@Test.com")], ["gone@test.com"]);
    expect(plan.map((p) => [p.email, p.status])).toEqual([
      ["stay@test.com", "queued"],
      ["gone@test.com", "skipped_unsubscribed"],
    ]);
    expect(countPlan(plan)).toEqual({ willGet: 1, unsubscribedSkipped: 1, held: 0 });
  });

  it("sends one copy per address, first contact wins", () => {
    const plan = planRecipients(
      [sub("1", "a@test.com"), { type: "client", id: "9", email: " A@test.com " }, sub("3", "b@test.com")],
      [],
    );
    expect(plan.map((p) => [p.email, p.contact_type, p.contact_id])).toEqual([
      ["a@test.com", "subscriber", "1"],
      ["b@test.com", "subscriber", "3"],
    ]);
  });

  it("ignores blank and malformed addresses", () => {
    expect(planRecipients([sub("1", ""), sub("2", "not-an-email"), sub("3", "ok@test.com")], [])).toHaveLength(1);
  });

  it("in test mode holds everyone off the test list, and still skips the unsubscribed", () => {
    const plan = planRecipients(
      [sub("1", "remi@test.com"), sub("2", "guest@test.com"), sub("3", "gone@test.com")],
      ["gone@test.com"],
      parseAllowlist("Remi@test.com, gone@test.com"),
    );
    expect(plan.map((p) => p.status)).toEqual(["queued", "failed", "skipped_unsubscribed"]);
    expect(plan[1].error).toBe(TEST_MODE_HOLD);
  });

  it("an empty test list means test mode is off", () => {
    expect(parseAllowlist("").size).toBe(0);
    expect(parseAllowlist(undefined).size).toBe(0);
    expect(planRecipients([sub("1", "a@test.com")], [], parseAllowlist(" ,"))[0].status).toBe("queued");
  });
});

describe("quiet hours (Pacific)", () => {
  // 2026-12-06 is in standard time (UTC-8); 2026-07-01 is daylight (UTC-7).
  it("is quiet from 9pm up to 8am", () => {
    expect(isQuietHours(new Date("2026-12-07T05:00:00Z"))).toBe(true); // 9:00pm
    expect(isQuietHours(new Date("2026-12-07T04:59:00Z"))).toBe(false); // 8:59pm
    expect(isQuietHours(new Date("2026-12-06T15:59:00Z"))).toBe(true); // 7:59am
    expect(isQuietHours(new Date("2026-12-06T16:00:00Z"))).toBe(false); // 8:00am
    expect(isQuietHours(new Date("2026-12-06T08:00:00Z"))).toBe(true); // midnight
  });

  it("follows daylight saving time", () => {
    expect(isQuietHours(new Date("2026-07-01T15:00:00Z"))).toBe(false); // 8:00am PDT
    expect(isQuietHours(new Date("2026-07-01T14:59:00Z"))).toBe(true); // 7:59am PDT
  });

  it("refuses the past and the quiet window, allows the day", () => {
    const now = new Date("2026-12-01T20:00:00Z");
    expect(checkSchedule(new Date("2026-12-01T19:00:00Z"), now).ok).toBe(false);
    expect(checkSchedule(new Date("2026-12-02T06:00:00Z"), now).ok).toBe(false); // 10pm
    expect(checkSchedule(new Date("2026-12-02T18:00:00Z"), now).ok).toBe(true); // 10am
    expect(checkSchedule(new Date("nope"), now).ok).toBe(false);
  });
});

describe("renderEmail", () => {
  const out = renderEmail({
    body: "Hey friends,\n\nBring water & a <towel>.\nSee https://example.com/map.\r\n\r\nGabe",
    unsubscribeUrl: "https://app.test/unsubscribe/tok",
    siteUrl: "https://wildwanderers.life/",
  });

  it("keeps paragraphs and line breaks, and escapes the body", () => {
    expect(out.html).toContain("<p style=\"margin:0 0 16px 0;\">Hey friends,</p>");
    expect(out.html).toContain("Bring water &amp; a &lt;towel&gt;.<br />");
    expect(out.html).not.toContain("<towel>");
  });

  it("links a full address and leaves the sentence's full stop outside it", () => {
    expect(out.html).toContain('<a href="https://example.com/map" style="color:#2E4A33;">https://example.com/map</a>.');
  });

  it("always carries the footer: unsubscribe link, then the tagline and site", () => {
    expect(out.html).toContain('<a href="https://app.test/unsubscribe/tok"');
    expect(out.html.indexOf("Unsubscribe")).toBeLessThan(out.html.indexOf("Strong hands, soft hearts."));
    expect(out.html).toContain(">wildwanderers.life</a>");
    expect(out.text).toContain("Unsubscribe: https://app.test/unsubscribe/tok\nStrong hands, soft hearts. · wildwanderers.life");
    expect(siteLabel("https://wildwanderers.life/")).toBe("wildwanderers.life");
  });
});

describe("renderEmail with a kids day's button", () => {
  const base = { body: "Hi", unsubscribeUrl: "https://app.test/unsubscribe/tok", siteUrl: "https://wildwanderers.life" };
  it("puts the family's own link after the message and before the footer", () => {
    const { html, text } = renderEmail({ ...base, rsvpUrl: "https://app.test/popup/rsvp/abc" });
    expect(html).toContain('href="https://app.test/popup/rsvp/abc"');
    expect(html.indexOf("We'll be there")).toBeLessThan(html.indexOf("Unsubscribe"));
    expect(text).toContain("We'll be there: https://app.test/popup/rsvp/abc\n\n--\nUnsubscribe:");
  });
  it("is not there otherwise", () => {
    expect(renderEmail(base).html).not.toContain("We'll be there");
  });
});

describe("baseUrl", () => {
  it("adds https:// when a setting leaves it out, so email links work", () => {
    expect(baseUrl("app.wildwanderers.life", "https://x.test")).toBe("https://app.wildwanderers.life");
    expect(baseUrl(" app.wildwanderers.life/ ", "https://x.test")).toBe("https://app.wildwanderers.life");
  });
  it("leaves a full URL alone and falls back when empty", () => {
    expect(baseUrl("https://app.wildwanderers.life/", "https://x.test")).toBe("https://app.wildwanderers.life");
    expect(baseUrl("http://localhost:3000", "https://x.test")).toBe("http://localhost:3000");
    expect(baseUrl("", "https://x.test")).toBe("https://x.test");
    expect(baseUrl(undefined, "https://x.test")).toBe("https://x.test");
  });
});

describe("unsubscribe token", () => {
  const claim = { orgId: "org-1", email: "Guest@Test.com", messageId: "msg-1" };

  it("round-trips, lowercasing the address", () => {
    const token = signUnsubscribeToken(claim, "secret");
    expect(readUnsubscribeToken(token, "secret")).toEqual({ orgId: "org-1", email: "guest@test.com", messageId: "msg-1" });
  });

  it("refuses a wrong secret, a tampered payload, and junk", () => {
    const token = signUnsubscribeToken(claim, "secret");
    expect(readUnsubscribeToken(token, "other")).toBeNull();
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ o: "org-1", e: "victim@test.com", m: null })).toString("base64url");
    expect(readUnsubscribeToken(`${forged}.${sig}`, "secret")).toBeNull();
    expect(readUnsubscribeToken("junk", "secret")).toBeNull();
    expect(readUnsubscribeToken(token, "")).toBeNull();
  });
});

describe("Resend webhook", () => {
  const secretBytes = Buffer.from("a-test-signing-key");
  const secret = `whsec_${secretBytes.toString("base64")}`;
  const now = new Date("2026-12-01T20:00:00Z");
  const timestamp = String(Math.floor(now.getTime() / 1000));
  const body = JSON.stringify({ type: "email.opened", data: { email_id: "abc" } });
  const good = createHmac("sha256", secretBytes).update(`msg_1.${timestamp}.${body}`).digest("base64");

  it("accepts a correctly signed delivery, among several signatures", () => {
    expect(verifyResendSignature({ id: "msg_1", timestamp, signature: `v1,${good}` }, body, secret, now)).toBe(true);
    expect(verifyResendSignature({ id: "msg_1", timestamp, signature: `v1,AAAA v1,${good}` }, body, secret, now)).toBe(true);
  });

  it("refuses a changed body, a wrong secret, a stale timestamp, and missing headers", () => {
    const h = { id: "msg_1", timestamp, signature: `v1,${good}` };
    expect(verifyResendSignature(h, body + " ", secret, now)).toBe(false);
    expect(verifyResendSignature(h, body, `whsec_${Buffer.from("other").toString("base64")}`, now)).toBe(false);
    expect(verifyResendSignature(h, body, secret, new Date(now.getTime() + 10 * 60_000))).toBe(false);
    expect(verifyResendSignature({ ...h, signature: null }, body, secret, now)).toBe(false);
    expect(verifyResendSignature(h, body, "", now)).toBe(false);
  });

  it("maps only the three events, and never walks a status back", () => {
    expect(statusForEvent("email.delivered")).toBe("delivered");
    expect(statusForEvent("email.opened")).toBe("opened");
    expect(statusForEvent("email.bounced")).toBe("bounced");
    expect(statusForEvent("email.clicked")).toBeNull();
    expect(statusesReplacedBy("delivered")).not.toContain("opened");
    expect(statusesReplacedBy("opened")).not.toContain("bounced");
    expect(statusesReplacedBy("delivered")).not.toContain("skipped_unsubscribed");
  });
});

describe("Pacific wall time", () => {
  it("turns a picker value into the right instant, winter and summer", () => {
    expect(zonedInputToDate("2026-12-06T07:30")?.toISOString()).toBe("2026-12-06T15:30:00.000Z");
    expect(zonedInputToDate("2026-07-01T07:30")?.toISOString()).toBe("2026-07-01T14:30:00.000Z");
    // The morning after clocks go back (Nov 1, 2026) is already standard time.
    expect(zonedInputToDate("2026-11-01T09:00")?.toISOString()).toBe("2026-11-01T17:00:00.000Z");
    expect(zonedInputToDate("nope")).toBeNull();
  });

  it("round-trips and formats in Pacific, whatever the machine's zone", () => {
    const at = new Date("2026-12-06T15:30:00Z");
    expect(dateToZonedInput(at)).toBe("2026-12-06T07:30");
    expect(formatInZone(at)).toBe("Sun, Dec 6, 7:30 AM PST");
  });
});

describe("findPlaceholder", () => {
  it("finds a blank left in the draft, and passes a finished one", () => {
    expect(findPlaceholder("Subject", "we meet [START TIME, Gabe fills in] at the park")).toBe("[START TIME, Gabe fills in]");
    expect(findPlaceholder("Subject", "we meet 8:00 at the park")).toBeNull();
  });
});
