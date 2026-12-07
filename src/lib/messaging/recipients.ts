// Who actually gets a message. Pure: the send path resolves an audience to
// contacts, then this decides each address's fate. One rule set, unit tested:
//
//   * one copy per address (lowercased), first contact wins
//   * anyone unsubscribed is skipped, never sent
//   * in test mode, only the allowed addresses are sent; the rest are held

export type Contact = {
  type: "subscriber" | "client";
  id: string;
  email: string;
};

export type PlannedRecipient = {
  contact_type: Contact["type"];
  contact_id: string;
  email: string; // lowercased
  status: "queued" | "skipped_unsubscribed" | "failed";
  error: string | null;
};

export const TEST_MODE_HOLD = "Held back: test mode is on, and this address is not on the test list.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return String(email ?? "").trim().toLowerCase();
}

// "a@x.com, B@y.com" from an env var becomes a lowercased set. Empty means
// test mode is off.
export function parseAllowlist(raw: string | undefined | null): Set<string> {
  return new Set(
    String(raw ?? "")
      .split(/[,\s]+/)
      .map(normalizeEmail)
      .filter((e) => EMAIL_RE.test(e)),
  );
}

export function planRecipients(
  contacts: Contact[],
  unsubscribed: Iterable<string>,
  testOnlyTo: Set<string> = new Set(),
): PlannedRecipient[] {
  const gone = new Set(Array.from(unsubscribed, normalizeEmail));
  const seen = new Set<string>();
  const out: PlannedRecipient[] = [];
  for (const c of contacts) {
    const email = normalizeEmail(c.email);
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const base = { contact_type: c.type, contact_id: c.id, email };
    if (gone.has(email)) out.push({ ...base, status: "skipped_unsubscribed", error: null });
    else if (testOnlyTo.size > 0 && !testOnlyTo.has(email)) out.push({ ...base, status: "failed", error: TEST_MODE_HOLD });
    else out.push({ ...base, status: "queued", error: null });
  }
  return out;
}

export type AudienceCount = { willGet: number; unsubscribedSkipped: number; held: number };

// The composer's live line: "8 will get this · 0 unsubscribed skipped".
export function countPlan(plan: PlannedRecipient[]): AudienceCount {
  return {
    willGet: plan.filter((p) => p.status === "queued").length,
    unsubscribedSkipped: plan.filter((p) => p.status === "skipped_unsubscribed").length,
    held: plan.filter((p) => p.status === "failed").length,
  };
}
