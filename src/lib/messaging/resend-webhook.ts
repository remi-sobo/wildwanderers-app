import { createHmac, timingSafeEqual } from "node:crypto";

// Resend signs its webhooks the Svix way: three headers (svix-id,
// svix-timestamp, svix-signature) and an HMAC-SHA256 over
// "<id>.<timestamp>.<raw body>" keyed by the endpoint's signing secret
// ("whsec_" + base64). Verified here with node:crypto, no SDK. Pure, so it is
// unit tested.

const TOLERANCE_SECONDS = 5 * 60;

export type WebhookHeaders = {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
};

export function verifyResendSignature(
  headers: WebhookHeaders,
  rawBody: string,
  secret: string,
  now: Date = new Date(),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;

  // Refuse old or future-dated deliveries so a captured request cannot be replayed.
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(now.getTime() / 1000 - ts) > TOLERANCE_SECONDS) return false;

  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();

  // The header is a space-separated list of "v1,<base64>" entries.
  for (const part of signature.split(" ")) {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) continue;
    const given = Buffer.from(value, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export type RecipientStatus = "delivered" | "opened" | "bounced";

// The three events that move a recipient row. Everything else is ignored.
export function statusForEvent(type: unknown): RecipientStatus | null {
  if (type === "email.delivered") return "delivered";
  if (type === "email.opened") return "opened";
  if (type === "email.bounced") return "bounced";
  return null;
}

// Which current statuses an event may overwrite. Events can arrive out of
// order, so an open is never walked back to delivered, and a bounce is final.
export function statusesReplacedBy(next: RecipientStatus): string[] {
  if (next === "delivered") return ["queued", "sent"];
  if (next === "opened") return ["queued", "sent", "delivered"];
  return ["queued", "sent", "delivered", "opened"];
}
