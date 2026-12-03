// Quick Workout: the rules that assemble a workout from the clip library.
// Spec: specs/WW_Quick_Workout_Spec.md.
//
// There is no AI in this path, on purpose. A client picks where they are, how
// long they have and what to work, and these fixed rules choose the moves from
// the coach's own library. The constants below are the whole of the logic, so
// the coach can read and approve them once.
//
// Pure: no database, no clock, no randomness beyond the seed it is given. The
// same choices and the same seed always give the same workout.

import type { CircuitFormat } from "@/lib/circuits/timeline";

// ── The choices ─────────────────────────────────────────────

export const WHERES = ["home", "gym", "outside"] as const;
export type Where = (typeof WHERES)[number];
export const WHERE_LABEL: Record<Where, string> = { home: "Home", gym: "Gym", outside: "Outside" };

// What each place has on hand. Home starts with nothing and the client adds
// what they own.
export const HOME_EXTRAS = ["dumbbell", "band", "kettlebell"] as const;
export type HomeExtra = (typeof HOME_EXTRAS)[number];
export const HOME_EXTRA_LABEL: Record<HomeExtra, string> = {
  dumbbell: "Dumbbells",
  band: "Bands",
  kettlebell: "Kettlebell",
};

export function equipmentFor(where: Where, homeExtras: readonly string[] = []): string[] {
  if (where === "gym") return ["none", "dumbbell", "kettlebell", "band", "step"];
  if (where === "outside") return ["none", "band", "step"];
  return ["none", ...HOME_EXTRAS.filter((e) => homeExtras.includes(e))];
}

export const MINUTES = [10, 20, 30, 45] as const;
export type Minutes = (typeof MINUTES)[number];

// How many rounds each length runs. Every round is three moves, run three
// times, so a round is nine intervals.
export const ROUNDS_FOR: Record<Minutes, number> = { 10: 1, 20: 2, 30: 3, 45: 4 };
export const MOVES_PER_ROUND = 3;
export const SETS_PER_ROUND = 3;
export const ROUND_REST_S = 60;
export const READY_S = 15;

// The work and rest pairs a client can pick. Each adds up to a minute, so the
// choice changes the feel of the workout and leaves its length within a few
// seconds of the same.
export const TIMINGS = [
  { id: "45-15", work_s: 45, rest_s: 15, label: "45 on, 15 off" },
  { id: "40-20", work_s: 40, rest_s: 20, label: "40 on, 20 off" },
  { id: "30-30", work_s: 30, rest_s: 30, label: "30 on, 30 off" },
] as const;
export type TimingId = (typeof TIMINGS)[number]["id"];
export const DEFAULT_TIMING: TimingId = "45-15";

export const FOCUSES = [
  "full_body",
  "lower",
  "upper",
  "core",
  "feet_ankles",
  "knees_hips",
  "posterior_chain",
] as const;
export type Focus = (typeof FOCUSES)[number];
export const FOCUS_LABEL: Record<Focus, string> = {
  full_body: "Full body",
  lower: "Lower",
  upper: "Upper",
  core: "Core",
  feet_ankles: "Feet and ankles",
  knees_hips: "Knees and hips",
  posterior_chain: "Posterior chain",
};
// The last three are the From the Ground Up series.
export const GROUND_UP: readonly Focus[] = ["feet_ankles", "knees_hips", "posterior_chain"];

// What each round draws, slot by slot. A slot lists the areas it accepts.
const LOWER = ["knees", "posterior_chain"];
const UPPER = ["upper_push", "upper_pull"];
export const RECIPE: Record<Focus, string[][]> = {
  full_body: [LOWER, ["core"], [...UPPER, "full_body"]],
  lower: [LOWER, LOWER, ["core"]],
  upper: [["upper_push"], ["upper_pull"], ["core"]],
  core: [["core"], ["core"], ["full_body"]],
  feet_ankles: [["feet", "ankles"], ["feet", "ankles"], ["core"]],
  knees_hips: [["knees"], ["knees"], ["posterior_chain"]],
  posterior_chain: [["posterior_chain"], ["posterior_chain"], ["core"]],
};
// Push and pull when possible: when one runs out, the other upper area fills in.
const SLOT_ALTERNATE: Record<string, string[]> = { upper_push: UPPER, upper_pull: UPPER };

// ── The library, as the rules see it ────────────────────────

export type QuickMove = {
  id: string;
  name: string;
  areas: string[];
  equipment: string;
  impact: string | null;
  posture: string | null;
};

export type QuickChoices = {
  where: Where;
  homeExtras: string[];
  minutes: Minutes;
  focus: Focus;
  timing: TimingId;
  noJumping: boolean;
  seed: number;
};

export type QuickWorkout = {
  ok: true;
  rounds: QuickMove[][];
  format: CircuitFormat;
  // True when the focus could not fill every round and the rules widened to
  // full body. The client is told in one plain line.
  widened: boolean;
  equipmentUsed: string[];
};
export type QuickResult = QuickWorkout | { ok: false; reason: "not_enough_moves" };

// A small seeded generator (mulberry32) so a shuffle can be replayed.
function rng(seed: number): () => number {
  let a = (seed | 0) + 0x6d2b79f5;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], seed: number): T[] {
  const out = [...list];
  const next = rng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The hard filters: equipment the client has, and, when they asked for no
// jumping, only moves the coach has marked low impact. A move with no impact
// set is left out of a no-jumping workout: unmarked is not the same as safe. Sorted by id first so the order never depends on how
// the library happened to be read.
export function eligibleMoves(library: QuickMove[], choices: Pick<QuickChoices, "where" | "homeExtras" | "noJumping">): QuickMove[] {
  const have = new Set(equipmentFor(choices.where, choices.homeExtras));
  return library
    .filter((m) => have.has(m.equipment) && (!choices.noJumping || m.impact === "low"))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const hasArea = (m: QuickMove, areas: string[]) => m.areas.some((a) => areas.includes(a));

function fill(pool: QuickMove[], recipe: string[][], rounds: number, anyArea: boolean): (QuickMove | null)[][] {
  const used = new Set<string>();
  const take = (areas: string[] | null): QuickMove | null => {
    const found = pool.find((m) => !used.has(m.id) && (areas === null || hasArea(m, areas)));
    if (found) used.add(found.id);
    return found ?? null;
  };
  const out: (QuickMove | null)[][] = [];
  for (let r = 0; r < rounds; r++) {
    out.push(
      recipe.map((slot) => {
        let pick = take(slot);
        if (!pick && slot.length === 1 && SLOT_ALTERNATE[slot[0]]) pick = take(SLOT_ALTERNATE[slot[0]]);
        if (!pick && anyArea) pick = take(null);
        return pick;
      }),
    );
  }
  return out;
}

const complete = (rounds: (QuickMove | null)[][]): rounds is QuickMove[][] => rounds.every((r) => r.every(Boolean));

// Standing before floor, so a round goes down to the floor once. Moves with no
// posture set keep their place between the two.
function ordered(round: QuickMove[]): QuickMove[] {
  const rank = (m: QuickMove) => (m.posture === "standing" ? 0 : m.posture === "floor" ? 2 : 1);
  return round
    .map((m, i) => ({ m, i }))
    .sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i)
    .map((x) => x.m);
}

export function formatFor(minutes: Minutes, timing: TimingId): CircuitFormat {
  const t = TIMINGS.find((x) => x.id === timing) ?? TIMINGS[0];
  return {
    rounds: ROUNDS_FOR[minutes],
    sets_per_round: SETS_PER_ROUND,
    work_s: t.work_s,
    rest_s: t.rest_s,
    round_rest_s: ROUND_REST_S,
    ready_s: READY_S,
  };
}

// Build the workout. Never repeats a move: when the focus cannot fill every
// round it widens (to the full body recipe, then to any area), and when even
// that is not enough it says so instead of padding.
export function buildQuickWorkout(library: QuickMove[], choices: QuickChoices): QuickResult {
  const rounds = ROUNDS_FOR[choices.minutes];
  const pool = shuffled(eligibleMoves(library, choices), choices.seed);

  let picked = fill(pool, RECIPE[choices.focus], rounds, false);
  let widened = false;
  if (!complete(picked)) {
    // Full body has nothing wider to name, so only another focus reports it.
    widened = choices.focus !== "full_body";
    picked = fill(pool, RECIPE.full_body, rounds, false);
    if (!complete(picked)) picked = fill(pool, RECIPE.full_body, rounds, true);
  }
  if (!complete(picked)) return { ok: false, reason: "not_enough_moves" };

  const final = picked.map(ordered);
  return {
    ok: true,
    rounds: final,
    format: formatFor(choices.minutes, choices.timing),
    widened,
    equipmentUsed: [...new Set(final.flat().map((m) => m.equipment))].filter((e) => e !== "none").sort(),
  };
}

// What can stand in for one move: unused moves the client has the equipment
// for that share an area with it, so the round keeps its shape.
export function swapOptions(
  library: QuickMove[],
  choices: Pick<QuickChoices, "where" | "homeExtras" | "noJumping">,
  workout: QuickMove[][],
  current: QuickMove,
): QuickMove[] {
  const inUse = new Set(workout.flat().map((m) => m.id));
  return eligibleMoves(library, choices)
    .filter((m) => !inUse.has(m.id) && hasArea(m, current.areas))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// A focus is offered only when the library has at least one clip in the areas
// it is named for. Feet and ankles stays closed until those clips exist.
export function focusOpen(library: QuickMove[], focus: Focus): boolean {
  const named = RECIPE[focus][0];
  return library.some((m) => hasArea(m, named));
}

// How many clips each area has, for the coach's view of the gaps.
export function countByArea(library: QuickMove[], areas: readonly string[]): { area: string; count: number }[] {
  return areas.map((area) => ({ area, count: library.filter((m) => m.areas.includes(area)).length }));
}

export function quickWorkoutName(focus: Focus, minutes: Minutes): string {
  return `Quick workout: ${FOCUS_LABEL[focus]}, ${minutes} min`;
}

// The saved choices, read back defensively: a row's params is whatever was
// stored, so nothing here trusts its shape.
export function readParams(params: unknown): { focus: Focus; minutes: Minutes; where: Where; saved: boolean } | null {
  if (!params || typeof params !== "object") return null;
  const p = params as Record<string, unknown>;
  if (!(FOCUSES as readonly unknown[]).includes(p.focus)) return null;
  if (!(MINUTES as readonly unknown[]).includes(p.minutes)) return null;
  if (!(WHERES as readonly unknown[]).includes(p.where)) return null;
  return { focus: p.focus as Focus, minutes: p.minutes as Minutes, where: p.where as Where, saved: p.saved === true };
}
