import { dateToZonedInput, findPlaceholder } from "@/lib/messaging/zone-time";
import { SERIES, type Series } from "@/lib/popup/series";

// The rules about a pop-up group's waiver, shared by the roll call, the
// owner's waiver editor and the walk-up form. Pure; unit tested. The public
// signing page's own gate is popup_open_waiver in the database.

export type WaiverKind = "popup_waiver" | "kids_popup_waiver";

// Both live on the Pop-ups page, never among the boys program's forms.
export const POPUP_WAIVER_KINDS: WaiverKind[] = ["popup_waiver", "kids_popup_waiver"];

export function waiverKind(series: Series): WaiverKind {
  return SERIES[series].kids ? "kids_popup_waiver" : "popup_waiver";
}

export type WaiverForm = {
  id: string;
  title: string;
  body: string | null;
  version: number;
  valid_through: string | null; // "YYYY-MM-DD"
  is_active: boolean;
};

// Real text, not the seeded stand-in or a draft with a blank left in it.
export function hasWaiverText(body: string | null): boolean {
  const text = (body ?? "").trim();
  return text !== "" && !text.startsWith("[PLACEHOLDER") && findPlaceholder(text) === null;
}

// The Pacific calendar date of an instant.
export function pacificDate(at: string | Date): string {
  return dateToZonedInput(typeof at === "string" ? new Date(at) : at).slice(0, 10);
}

// A date string holds on a day when it has no end, or ends that day or later.
export function holdsOn(validThrough: string | null, day: string | Date): boolean {
  return validThrough === null || validThrough >= pacificDate(day);
}

export function isWaiverReady(form: WaiverForm | null, day: string | Date): boolean {
  return !!form && form.is_active && hasWaiverText(form.body) && holdsOn(form.valid_through, day);
}
