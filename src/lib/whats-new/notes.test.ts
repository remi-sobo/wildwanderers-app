import { describe, expect, it } from "vitest";
import { NOTES, notesFor, type Note } from "./notes";

const now = Date.parse("2027-01-10T12:00:00Z");
const note = (id: string, date: string, ownerOnly = false): Note => ({ id, date, title: id, body: "b", ownerOnly });
const notes = [note("new", "2027-01-09"), note("owner", "2027-01-08", true), note("old", "2026-12-20")];

describe("notesFor", () => {
  it("gives the owner recent notes and drops old ones", () => {
    expect(notesFor("owner", notes, now).map((n) => n.id)).toEqual(["new", "owner"]);
  });
  it("keeps owner notes from a coach", () => {
    expect(notesFor("coach", notes, now).map((n) => n.id)).toEqual(["new"]);
  });
  it("gives everyone else nothing", () => {
    for (const role of ["client", "parent", "advisor", undefined]) expect(notesFor(role, notes, now)).toEqual([]);
  });
});

it("every note has its own id and a real date", () => {
  expect(new Set(NOTES.map((n) => n.id)).size).toBe(NOTES.length);
  for (const n of NOTES) expect(Number.isNaN(Date.parse(n.date))).toBe(false);
});
