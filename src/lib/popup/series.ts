import { dateToZonedInput } from "@/lib/messaging/zone-time";

// The pop-up groups (specs/kids-popups.md). Pure and shared by the server and
// the browser. The keys match popup_days.series and list_memberships.list_key.

export const SERIES_KEYS = ["popup_sunday", "kids_3to5", "kids_k2"] as const;
export type Series = (typeof SERIES_KEYS)[number];

export type SeriesInfo = {
  key: Series;
  // The switcher and headings.
  label: string;
  // Mid-sentence: "on the ___ list".
  listName: string;
  kids: boolean;
  // The usual day and time, filled in on Add a day. end is null where the
  // length has not been set yet, so the form leaves it blank.
  weekday: number; // 0 is Sunday
  start: string;
  end: string | null;
  // Who the group is for. The database holds the same ages in
  // popup_series_ages, and has the last word. maxAge null is adults too.
  minAge: number;
  maxAge: number | null;
};

export const SERIES: Record<Series, SeriesInfo> = {
  popup_sunday: {
    key: "popup_sunday",
    label: "Sunday",
    listName: "pop-up",
    kids: false,
    weekday: 0,
    start: "08:00",
    end: "09:30",
    minAge: 10,
    maxAge: null,
  },
  kids_3to5: {
    key: "kids_3to5",
    label: "Kids 3 to 5",
    listName: "Kids 3 to 5",
    kids: true,
    weekday: 4,
    start: "11:00",
    end: "11:30",
    minAge: 3,
    maxAge: 5,
  },
  kids_k2: {
    key: "kids_k2",
    label: "Kids K to 2nd",
    listName: "Kids K to 2nd",
    kids: true,
    weekday: 6,
    start: "11:00",
    end: null,
    // Working ages until the owner confirms (open question 3 in the spec).
    minAge: 5,
    maxAge: 8,
  },
};

export function isSeries(v: unknown): v is Series {
  return typeof v === "string" && (SERIES_KEYS as readonly string[]).includes(v);
}

// Whether a guest belongs on a group's roll. An adult has no age on file, so
// they fit Sunday and never a kids group.
export function fitsSeries(age: number | null, series: Series): boolean {
  const { kids, minAge, maxAge } = SERIES[series];
  if (age === null) return !kids;
  return age >= minAge && (maxAge === null || age <= maxAge);
}

// The next open date for a group as "YYYY-MM-DD": its usual weekday, today or
// later, that has no day on it yet. Only a suggestion; the owner can change it.
export function nextOpenDate(series: Series, takenIso: string[], now: Date = new Date()): string {
  const taken = new Set(takenIso.map((iso) => dateToZonedInput(new Date(iso)).slice(0, 10)));
  const [y, m, d] = dateToZonedInput(now).slice(0, 10).split("-").map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!));
  day.setUTCDate(day.getUTCDate() + ((SERIES[series].weekday - day.getUTCDay() + 7) % 7));
  while (taken.has(day.toISOString().slice(0, 10))) day.setUTCDate(day.getUTCDate() + 7);
  return day.toISOString().slice(0, 10);
}
