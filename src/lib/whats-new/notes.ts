// What's new in the app (specs/whats-new.md), newest first. Add a note in the
// pull request that ships something the owner or a coach would notice: say what
// they can do now, in one or two sentences.
//
// Never import this from a client component, except for its types. The server
// picks the notes a person may read.

export type Note = {
  // Never reuse or change one: browsers remember which they have shown.
  id: string;
  // The day it goes live, YYYY-MM-DD.
  date: string;
  title: string;
  body: string;
  link?: { href: string; label: string };
  // The screen it is about is for the owner only.
  ownerOnly?: boolean;
};

// What the browser gets.
export type ShownNote = Pick<Note, "id" | "title" | "body" | "link">;

// What /api/whats-new answers.
export type LiveVersion = { build: string; notes: ShownNote[] };

// The version this code was built as (next.config.mjs).
export const BUILD = process.env.APP_BUILD ?? "";

export const NOTES: Note[] = [
  {
    id: "2026-12-30-plain-words",
    date: "2026-12-30",
    title: "Plainer words across the app",
    body: "We rewrote labels, empty screens and help text so they are easier to understand. Your buttons and pages are in the same places. Anything you wrote yourself is the same.",
  },
  {
    id: "2026-12-28-phone-edges",
    date: "2026-12-28",
    title: "A better fit on your phone",
    body: "Add a task now opens in full from the top of any screen. The app also fits the new folding iPhone, open or closed, and a phone held sideways shows more of the page.",
  },
  {
    id: "2026-12-27-kids-popups",
    date: "2026-12-27",
    title: "Kids pop-ups have their own place",
    body: "Kids 3 to 5 and Kids K to 2nd each have a list, days and a roll call with one line per kid. Add your kids waiver on the Days tab first. Parents can sign once it is there.",
    link: { href: "/fitness/popup?group=kids_3to5&list=days", label: "Open kids days" },
    ownerOnly: true,
  },
  {
    id: "2026-12-27-park-email",
    date: "2026-12-27",
    title: "Email the park, and see who is coming",
    body: "On a kids day, tap Send this week's park. It fills in an email for you to check and send. Parents tap a button to say how many kids they are bringing.",
    ownerOnly: true,
  },
  {
    id: "2026-12-27-edit-waivers",
    date: "2026-12-27",
    title: "Change your waivers yourself",
    body: "Update the words or the end date on any group's Days tab. Everyone signs again after a change.",
    link: { href: "/fitness/popup?list=days", label: "Open the Sunday waiver" },
    ownerOnly: true,
  },
];

const SHOWN_FOR_DAYS = 14;

// The recent notes this person may read. Only the owner and coaches get any.
export function notesFor(role: string | undefined, notes: Note[] = NOTES, now: number = Date.now()): ShownNote[] {
  if (role !== "owner" && role !== "coach") return [];
  return notes
    .filter((n) => now - Date.parse(n.date) < SHOWN_FOR_DAYS * 86_400_000)
    .filter((n) => !n.ownerOnly || role === "owner")
    .map(({ id, title, body, link }) => ({ id, title, body, link }));
}
