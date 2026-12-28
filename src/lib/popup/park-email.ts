import { MESSAGING_TIME_ZONE } from "@/lib/messaging/quiet-hours";
import { SERIES, type Series } from "@/lib/popup/series";

// The first draft of a kids group's weekly email. Pure; unit tested. It only
// says what the day's row says. What to bring is left as a bracketed blank,
// which the send path refuses until the owner fills it in.

export type PopupDayFacts = { series: Series; starts_at: string; ends_at: string | null; location: string | null };

const GROUP_WORDS: Partial<Record<Series, string>> = {
  kids_3to5: "Our ages 3 to 5 group",
  kids_k2: "Our K to 2nd group",
};

function fmt(iso: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: MESSAGING_TIME_ZONE, ...opts }).format(new Date(iso));
}

// "Thursday, January 7"
export function longDay(iso: string): string {
  return fmt(iso, { weekday: "long", month: "long", day: "numeric" });
}

// "11:00 AM to 11:30 AM", or just the start when no end is set.
export function timeRange(start: string, end: string | null): string {
  const t = (iso: string) => fmt(iso, { hour: "numeric", minute: "2-digit" });
  return end ? `${t(start)} to ${t(end)}` : t(start);
}

export function parkDraft(day: PopupDayFacts, signature: string): { subject: string; body: string } {
  const when = longDay(day.starts_at);
  const group = GROUP_WORDS[day.series] ?? `Our ${SERIES[day.series].listName} group`;
  return {
    subject: `${SERIES[day.series].label}: the park for ${when}`,
    body: [
      "Hey friends,",
      `${group} meets ${when}, ${timeRange(day.starts_at, day.ends_at)}.`,
      `The park: ${day.location ?? "[the park]"}`,
      "What to bring: [what to bring]",
      "A parent or guardian stays for the whole session.",
      "Tap the button below to tell us how many kids are coming.",
      "See you out there.",
      signature,
    ].join("\n\n"),
  };
}

// Whether the email still names the park on the day, so a park changed after
// the draft was written gets noticed.
export function namesThePark(body: string, location: string | null): boolean {
  if (!location?.trim()) return false;
  return body.toLowerCase().includes(location.trim().toLowerCase());
}
