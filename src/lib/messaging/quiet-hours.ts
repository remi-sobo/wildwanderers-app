// Nobody gets a scheduled message late at night or before breakfast. A
// message may not be scheduled between 9pm and 8am in the messaging time
// zone. Pure, so the server enforces it and the composer explains it with the
// same rule.

// One org today, on the Peninsula. When a second org needs a different zone
// this becomes a column on organizations; nothing else here changes.
export const MESSAGING_TIME_ZONE = "America/Los_Angeles";

export const QUIET_START_HOUR = 21; // 9pm
export const QUIET_END_HOUR = 8; // 8am

export const QUIET_HOURS_NOTE =
  "Scheduled messages go out between 8am and 9pm Pacific, so nobody's phone buzzes at night. Pick a time in that window.";

// The hour of the day (0 to 23) at this instant in the given time zone.
export function hourInZone(at: Date, timeZone: string = MESSAGING_TIME_ZONE): number {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(at);
  return Number(hour) % 24;
}

// True from 9:00pm up to, not including, 8:00am.
export function isQuietHours(at: Date, timeZone: string = MESSAGING_TIME_ZONE): boolean {
  const hour = hourInZone(at, timeZone);
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
}

export type ScheduleCheck = { ok: true } | { ok: false; error: string };

// Whether a message may be scheduled for this instant.
export function checkSchedule(scheduledFor: Date, now: Date = new Date()): ScheduleCheck {
  if (Number.isNaN(scheduledFor.getTime())) return { ok: false, error: "Pick a date and time." };
  if (scheduledFor.getTime() <= now.getTime()) {
    return { ok: false, error: "That time has passed. Pick a later one, or send now." };
  }
  if (isQuietHours(scheduledFor)) return { ok: false, error: QUIET_HOURS_NOTE };
  return { ok: true };
}
