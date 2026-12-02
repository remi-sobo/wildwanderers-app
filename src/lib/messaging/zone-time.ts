import { MESSAGING_TIME_ZONE } from "@/lib/messaging/quiet-hours";

// The schedule picker speaks Pacific time whatever zone the phone is in. A
// datetime-local value is a wall-clock time with no zone, so these turn a
// Pacific wall time into a real instant and back. Pure; unit tested.

type Wall = { y: number; mo: number; d: number; h: number; mi: number };

function wallAt(at: Date, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { y: n("year"), mo: n("month"), d: n("day"), h: n("hour") % 24, mi: n("minute") };
}

// How far the zone's wall clock is ahead of UTC at this instant, in ms.
function offsetAt(at: Date, timeZone: string): number {
  const w = wallAt(at, timeZone);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi) - Math.floor(at.getTime() / 60_000) * 60_000;
}

// "2026-12-06T07:30" as a Pacific wall time becomes the instant it names.
// Returns null for anything that is not a full date and time.
export function zonedInputToDate(local: string, timeZone: string = MESSAGING_TIME_ZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(local ?? ""));
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(guess)) return null;
  // Two passes settle the offset on either side of a daylight saving change.
  let at = guess - offsetAt(new Date(guess), timeZone);
  at = guess - offsetAt(new Date(at), timeZone);
  return new Date(at);
}

const pad = (n: number) => String(n).padStart(2, "0");

// The reverse: an instant as the picker's value, in Pacific wall time.
export function dateToZonedInput(at: Date, timeZone: string = MESSAGING_TIME_ZONE): string {
  const w = wallAt(at, timeZone);
  return `${w.y}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
}

// "Sun, Dec 6, 7:30 AM PST" for lists and confirmations.
export function formatInZone(iso: string | Date, timeZone: string = MESSAGING_TIME_ZONE): string {
  const at = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

// A blank left in a draft, like "[START TIME, Gabe fills in]". A message with
// one never goes to the list.
export function findPlaceholder(...parts: string[]): string | null {
  for (const part of parts) {
    const m = /\[[^\]\n]{1,80}\]/.exec(String(part ?? ""));
    if (m) return m[0];
  }
  return null;
}
