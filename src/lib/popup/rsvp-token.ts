import { createHmac, timingSafeEqual } from "node:crypto";

// The "We'll be there" link in a kids group's email. It names one family and
// one day by id only (never an email, a name or the park) and is signed, so
// nobody can answer for a family whose link they were not given. It shares
// the unsubscribe secret, with its own prefix in the signature so one kind of
// link can never stand in for the other.

export type RsvpClaim = { dayId: string; subscriberId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`popup-rsvp:${payload}`).digest("base64url");
}

export function signRsvpToken(claim: RsvpClaim, secret: string): string {
  const payload = Buffer.from(`${claim.dayId}:${claim.subscriberId}`).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

// The claim, only when the signature holds. Anything else is null.
export function readRsvpToken(token: string, secret: string): RsvpClaim | null {
  if (!secret || typeof token !== "string" || token.length > 500) return null;
  const [payload, given, extra] = token.split(".");
  if (!payload || !given || extra !== undefined) return null;
  const a = Buffer.from(given);
  const b = Buffer.from(sign(payload, secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [dayId, subscriberId, more] = Buffer.from(payload, "base64url").toString("utf8").split(":");
  if (!dayId || !subscriberId || more !== undefined || !UUID_RE.test(dayId) || !UUID_RE.test(subscriberId)) return null;
  return { dayId, subscriberId };
}
