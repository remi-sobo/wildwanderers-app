import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseImportCsv } from "@/lib/exercises/library";
import { buildTimeline } from "@/lib/circuits/timeline";
import {
  FOCUSES,
  MINUTES,
  ROUNDS_FOR,
  TIMINGS,
  WHERES,
  buildQuickWorkout,
  countByArea,
  eligibleMoves,
  equipmentFor,
  focusOpen,
  readParams,
  swapOptions,
  type QuickChoices,
  type QuickMove,
} from "./rules";

// The real library: the 36 Cooley clips, with the tags they will be imported
// with. If the tags change, these tests follow.
const parsed = parseImportCsv(readFileSync("supabase/seed/cooley_library_import.csv", "utf8"));
if (!parsed.ok) throw new Error(parsed.error);
const LIBRARY: QuickMove[] = parsed.rows.map((r) => ({
  id: r.slug,
  name: r.name,
  areas: r.areas,
  equipment: r.equipment,
  impact: r.impact,
  posture: r.posture,
}));

const base: QuickChoices = {
  where: "outside",
  homeExtras: [],
  minutes: 20,
  focus: "lower",
  timing: "45-15",
  noJumping: true,
  seed: 1,
};

const JUMPING = ["squat-jump", "burpee", "mountain-climbers"];

describe("equipmentFor", () => {
  it("gives each place what the spec says", () => {
    expect(equipmentFor("home")).toEqual(["none"]);
    expect(equipmentFor("home", ["band", "kettlebell", "barbell"])).toEqual(["none", "band", "kettlebell"]);
    expect(equipmentFor("outside")).toEqual(["none", "band", "step"]);
    expect(equipmentFor("gym")).toHaveLength(5);
  });
});

describe("the spec's own example", () => {
  it("Outside, 20 min, Lower, no jumping gives six distinct lower or core moves", () => {
    const w = buildQuickWorkout(LIBRARY, base);
    if (!w.ok) throw new Error("expected a workout");
    const moves = w.rounds.flat();
    expect(moves).toHaveLength(6);
    expect(new Set(moves.map((m) => m.id)).size).toBe(6);
    expect(w.widened).toBe(false);
    for (const m of moves) {
      expect(m.areas.some((a) => ["knees", "posterior_chain", "core"].includes(a))).toBe(true);
      expect(["dumbbell", "kettlebell"]).not.toContain(m.equipment);
      expect(JUMPING).not.toContain(m.id);
    }
    // Two lower and one core in every round.
    for (const round of w.rounds) {
      expect(round.filter((m) => m.areas.some((a) => ["knees", "posterior_chain"].includes(a))).length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("every combination", () => {
  it("never repeats a move, never uses equipment the client lacks, and honours no jumping", () => {
    let built = 0;
    for (const where of WHERES) {
      for (const minutes of MINUTES) {
        for (const focus of FOCUSES) {
          for (const noJumping of [true, false]) {
            for (const homeExtras of where === "home" ? [[], ["dumbbell", "band", "kettlebell"]] : [[]]) {
              for (const seed of [1, 7, 2026]) {
                const choices: QuickChoices = { where, homeExtras, minutes, focus, timing: "45-15", noJumping, seed };
                const w = buildQuickWorkout(LIBRARY, choices);
                if (!w.ok) continue;
                built += 1;
                const moves = w.rounds.flat();
                const label = JSON.stringify(choices);
                expect(w.rounds, label).toHaveLength(ROUNDS_FOR[minutes]);
                expect(moves, label).toHaveLength(ROUNDS_FOR[minutes] * 3);
                expect(new Set(moves.map((m) => m.id)).size, label).toBe(moves.length);
                const have = equipmentFor(where, homeExtras);
                for (const m of moves) {
                  expect(have, label).toContain(m.equipment);
                  if (noJumping) expect(m.impact, label).not.toBe("high");
                }
              }
            }
          }
        }
      }
    }
    expect(built).toBeGreaterThan(300);
  });

  it("fills every length for Full body, Lower and Core in every place", () => {
    for (const where of WHERES) {
      for (const minutes of MINUTES) {
        for (const focus of ["full_body", "lower", "core"] as const) {
          const w = buildQuickWorkout(LIBRARY, { ...base, where, minutes, focus });
          expect(w.ok, `${where} ${minutes} ${focus}`).toBe(true);
        }
      }
    }
  });
});

describe("determinism", () => {
  it("gives the same workout for the same choices and seed, and a different one after a shuffle", () => {
    const ids = (seed: number) => {
      const w = buildQuickWorkout(LIBRARY, { ...base, seed });
      return w.ok ? w.rounds.flat().map((m) => m.id) : [];
    };
    expect(ids(42)).toEqual(ids(42));
    expect(ids(42)).not.toEqual(ids(43));
  });

  it("does not depend on the order the library was read in", () => {
    const a = buildQuickWorkout(LIBRARY, base);
    const b = buildQuickWorkout([...LIBRARY].reverse(), base);
    expect(a).toEqual(b);
  });
});

describe("widening and running out", () => {
  it("widens to full body when the focus cannot fill the rounds, and says so", () => {
    // Outside there is one pulling move (the band pull-apart), so 45 minutes of
    // Upper cannot be filled from upper moves alone.
    const w = buildQuickWorkout(LIBRARY, { ...base, focus: "upper", minutes: 45 });
    if (!w.ok) throw new Error("expected a workout");
    expect(w.widened).toBe(true);
    expect(new Set(w.rounds.flat().map((m) => m.id)).size).toBe(12);
  });

  it("uses push and pull together when it can", () => {
    const w = buildQuickWorkout(LIBRARY, { ...base, where: "gym", focus: "upper", minutes: 10 });
    if (!w.ok) throw new Error("expected a workout");
    const areas = w.rounds[0].flatMap((m) => m.areas);
    expect(areas).toContain("upper_push");
    expect(areas).toContain("upper_pull");
  });

  it("refuses to pad when the library is too small", () => {
    const tiny = LIBRARY.slice(0, 4);
    expect(buildQuickWorkout(tiny, { ...base, where: "gym", minutes: 20 })).toEqual({ ok: false, reason: "not_enough_moves" });
  });
});

describe("order within a round", () => {
  it("puts standing moves before floor moves", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = buildQuickWorkout(LIBRARY, { ...base, where: "gym", focus: "full_body", minutes: 30, seed });
      if (!w.ok) throw new Error("expected a workout");
      for (const round of w.rounds) {
        const firstFloor = round.findIndex((m) => m.posture === "floor");
        const lastStanding = round.map((m) => m.posture).lastIndexOf("standing");
        if (firstFloor !== -1 && lastStanding !== -1) expect(lastStanding).toBeLessThan(firstFloor);
      }
    }
  });
});

describe("timing", () => {
  it("keeps the length within seconds whichever work and rest pair is picked", () => {
    const totals = TIMINGS.map((t) => {
      const w = buildQuickWorkout(LIBRARY, { ...base, timing: t.id, minutes: 30, where: "gym" });
      if (!w.ok) throw new Error("expected a workout");
      expect(w.format.work_s + w.format.rest_s).toBe(60);
      const items = w.rounds.flatMap((round, r) => round.map((m, p) => ({ round: r + 1, position: p + 1, movementId: m.id })));
      return buildTimeline(w.format, items).totalMs;
    });
    // 45 and 15 is The Grizzly's 29:00. The others land within 15 seconds of
    // it, because there is no rest after the last interval.
    expect(totals[0]).toBe(29 * 60 * 1000);
    for (const t of totals) expect(Math.abs(t - totals[0])).toBeLessThanOrEqual(15_000);
  });
});

describe("swapOptions", () => {
  it("offers unused moves from the same area that the client has the gear for", () => {
    const w = buildQuickWorkout(LIBRARY, base);
    if (!w.ok) throw new Error("expected a workout");
    const current = w.rounds[0][0];
    const options = swapOptions(LIBRARY, base, w.rounds, current);
    expect(options.length).toBeGreaterThan(0);
    const inUse = w.rounds.flat().map((m) => m.id);
    for (const o of options) {
      expect(inUse).not.toContain(o.id);
      expect(o.areas.some((a) => current.areas.includes(a))).toBe(true);
      expect(equipmentFor("outside")).toContain(o.equipment);
      expect(o.impact).not.toBe("high");
    }
  });
});

describe("what is open", () => {
  it("keeps Feet and ankles closed until those clips exist", () => {
    expect(focusOpen(LIBRARY, "feet_ankles")).toBe(false);
    expect(focusOpen(LIBRARY, "lower")).toBe(true);
    expect(countByArea(LIBRARY, ["feet", "ankles", "core"])).toEqual([
      { area: "feet", count: 0 },
      { area: "ankles", count: 0 },
      { area: "core", count: LIBRARY.filter((m) => m.areas.includes("core")).length },
    ]);
  });

  it("drops high impact moves only when asked", () => {
    const withJumps = eligibleMoves(LIBRARY, { where: "gym", homeExtras: [], noJumping: false }).map((m) => m.id);
    const without = eligibleMoves(LIBRARY, { where: "gym", homeExtras: [], noJumping: true }).map((m) => m.id);
    for (const j of JUMPING) {
      expect(withJumps).toContain(j);
      expect(without).not.toContain(j);
    }
  });
});

describe("readParams", () => {
  it("reads good params and rejects anything else", () => {
    expect(readParams({ focus: "lower", minutes: 20, where: "outside", saved: true })).toEqual({
      focus: "lower",
      minutes: 20,
      where: "outside",
      saved: true,
    });
    expect(readParams({ focus: "arms", minutes: 20, where: "outside" })).toBeNull();
    expect(readParams({ focus: "lower", minutes: 25, where: "outside" })).toBeNull();
    expect(readParams(null)).toBeNull();
    expect(readParams("x")).toBeNull();
  });
});
