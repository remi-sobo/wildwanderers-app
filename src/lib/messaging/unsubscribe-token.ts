import { createHmac, timingSafeEqual } from "node:crypto";

// The unsubscribe link in every email footer carries a signed token: which
// org, which address, and (when known) which message. Signed with a server
// secret so nobody can unsubscribe an address they were not sent, and the
// link needs no account. Tokens do not expire: an old email's link must keep
// working.

export type UnsubscribeClaim = {
  orgId: string;
  email: string; // lowercased
  messageId: string | null;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signUnsubscribeToken(claim: UnsubscribeClaim, secret: string): string {
  const payload = b64url(
    JSON.stringify({ o: claim.orgId, e: claim.email.toLowerCase(), m: claim.messageId ?? null }),
  );
  return `${payload}.${sign(payload, secret)}`;
}

// Returns the claim only when the signature holds. Anything else is null.
export function readUnsubscribeToken(token: string, secret: string): UnsubscribeClaim | null {
  if (!secret || typeof token !== "string" || token.length > 2000) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(payload, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const raw = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      o?: unknown;
      e?: unknown;
      m?: unknown;
    };
    if (typeof raw.o !== "string" || typeof raw.e !== "string" || !raw.o || !raw.e) return null;
    return {
      orgId: raw.o,
      email: raw.e.toLowerCase(),
      messageId: typeof raw.m === "string" && raw.m ? raw.m : null,
    };
  } catch {
    return null;
  }
}
