import type { Audience } from "@/lib/messaging/audiences";
import { SERIES, type Series } from "@/lib/popup/series";

// Small shared rules for RSVPs. Pure.

export const MAX_RSVP_KIDS = 10;

// Whether an email carries the "We'll be there" button: it is about a kids
// day, and goes to that day's group or to people picked by hand.
export function carriesRsvp(audience: Audience, daySeries: Series | null): boolean {
  return daySeries !== null && SERIES[daySeries].kids && (audience === daySeries || audience === "custom");
}

export type RsvpCount = { families: number; kids: number };

export function countRsvps(rows: { status: string; kids_count: number }[]): RsvpCount {
  const going = rows.filter((r) => r.status === "going");
  return { families: going.length, kids: going.reduce((n, r) => n + r.kids_count, 0) };
}

export function kidsLabel(n: number): string {
  return `${n} ${n === 1 ? "kid" : "kids"}`;
}

// "6 families, 8 kids coming"
export function rsvpLabel({ families, kids }: RsvpCount): string {
  if (families === 0) return "No answers yet";
  return `${families} ${families === 1 ? "family" : "families"}, ${kidsLabel(kids)} coming`;
}
