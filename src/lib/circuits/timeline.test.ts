import { describe, expect, it } from "vitest";
import {
  buildCues,
  buildTimeline,
  clockAt,
  cuesBetween,
  formatClock,
  skipTarget,
  wholeMinutes,
  type CircuitFormat,
  type TimelineItem,
} from "./timeline";

const GRIZZLY: CircuitFormat = { rounds: 3, sets_per_round: 3, work_s: 45, rest_s: 15, round_rest_s: 60, ready_s: 15 };

const items = (rounds: number, perRound = 3): TimelineItem[] =>
  Array.from({ length: rounds * perRound }, (_, i) => ({
    round: Math.floor(i / perRound) + 1,
    position: (i % perRound) + 1,
    movementId: `m${i + 1}`,
  }));

const grizzly = buildTimeline(GRIZZLY, items(3));

describe("buildTimeline", () => {
  it("lays out The Grizzly as the approved video runs it", () => {
    expect(grizzly.workBlocks).toBe(27);
    expect(grizzly.moves).toHaveLength(9);
    // 15s get ready, then 29:00 in all, matching the video's chapters.
    expect(grizzly.totalMs).toBe(29 * 60 * 1000);
    expect(wholeMinutes(grizzly.totalMs)).toBe(29);
    expect(grizzly.roundStarts).toEqual([9, 18]);
  });

  it("starts each round where the video's chapters put it", () => {
    const firstWorkOf = (round: number) =>
      grizzly.segments.find((s) => s.kind === "work" && s.round === round)!.startMs / 1000;
    expect(firstWorkOf(1)).toBe(15);
    expect(firstWorkOf(2)).toBe(15 + 600);
    expect(firstWorkOf(3)).toBe(15 + 1200);
  });

  it("runs the circuit A B C three times, not each move three times", () => {
    const round1 = grizzly.segments.filter((s) => s.kind === "work" && s.round === 1);
    expect(round1.map((s) => s.moveIndex)).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2]);
    expect(round1.map((s) => s.set)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
  });

  it("shows the next move during a rest, and the next round's first move in a round rest", () => {
    const kinds = grizzly.segments.slice(0, 4).map((s) => [s.kind, s.moveIndex]);
    expect(kinds).toEqual([["ready", 0], ["work", 0], ["rest", 1], ["work", 1]]);
    const roundRests = grizzly.segments.filter((s) => s.kind === "round_rest");
    expect(roundRests.map((s) => [s.round, s.moveIndex, s.durationMs])).toEqual([
      [1, 3, 75000],
      [2, 6, 75000],
    ]);
  });

  it("ends on the last work interval with no rest after it", () => {
    expect(grizzly.segments.at(-1)).toMatchObject({ kind: "work", round: 3, set: 3, moveIndex: 8, block: 26 });
  });

  it("has no gaps or overlaps", () => {
    let t = 0;
    for (const s of grizzly.segments) {
      expect(s.startMs).toBe(t);
      t += s.durationMs;
    }
    expect(t).toBe(grizzly.totalMs);
  });

  it("skips an empty round and handles a workout with no moves", () => {
    const sparse = buildTimeline(GRIZZLY, items(3).filter((i) => i.round !== 2));
    expect(sparse.rounds).toEqual([1, 3]);
    expect(sparse.workBlocks).toBe(18);
    const empty = buildTimeline(GRIZZLY, []);
    expect(empty).toMatchObject({ totalMs: 0, workBlocks: 0, segments: [] });
    expect(clockAt(empty, 0).done).toBe(true);
  });

  it("gives a one round workout nine minutes", () => {
    const one = buildTimeline({ ...GRIZZLY, rounds: 1 }, items(1));
    expect(formatClock(one.totalMs)).toBe("9:00");
  });
});

describe("clockAt", () => {
  it("counts down whole seconds the way a timer reads", () => {
    expect(clockAt(grizzly, 0)).toMatchObject({ index: 0, secondsShown: 15, done: false });
    expect(clockAt(grizzly, 14_999).secondsShown).toBe(1);
    const work = clockAt(grizzly, 15_000);
    expect(work.segment).toMatchObject({ kind: "work", round: 1, set: 1 });
    expect(work.secondsShown).toBe(45);
    expect(clockAt(grizzly, 15_001).secondsShown).toBe(45);
    expect(clockAt(grizzly, 16_000).secondsShown).toBe(44);
  });

  it("is on the right interval at 10 and 20 minutes", () => {
    // 10:00 on the clock is 9:45 after round 1 began: the round rest.
    expect(clockAt(grizzly, 10 * 60_000).segment).toMatchObject({ kind: "round_rest", round: 1 });
    expect(clockAt(grizzly, 10 * 60_000 + 15_000).segment).toMatchObject({ kind: "work", round: 2, set: 1 });
    expect(clockAt(grizzly, 20 * 60_000 + 15_000).segment).toMatchObject({ kind: "work", round: 3, set: 1 });
  });

  it("reports done at the end and never before", () => {
    expect(clockAt(grizzly, grizzly.totalMs - 1).done).toBe(false);
    expect(clockAt(grizzly, grizzly.totalMs)).toMatchObject({ done: true, totalLeftMs: 0 });
    expect(clockAt(grizzly, -50).index).toBe(0);
  });
});

describe("cues", () => {
  const cues = buildCues(grizzly);

  it("ticks 3, 2, 1 into every change and marks go and stop on each work interval", () => {
    expect(cues.filter((c) => c.kind === "go")).toHaveLength(27);
    expect(cues.filter((c) => c.kind === "stop")).toHaveLength(27);
    expect(cues.slice(0, 4)).toEqual([
      { atMs: 12_000, kind: "tick" },
      { atMs: 13_000, kind: "tick" },
      { atMs: 14_000, kind: "tick" },
      { atMs: 15_000, kind: "go" },
    ]);
    expect(cues.at(-1)).toEqual({ atMs: grizzly.totalMs, kind: "stop" });
  });

  it("lands go on the clock at the start of rounds 2 and 3", () => {
    const goes = cues.filter((c) => c.kind === "go").map((c) => c.atMs);
    expect(goes).toContain(615_000);
    expect(goes).toContain(1_215_000);
  });

  it("adds a switch at the halfway point only where asked", () => {
    const workIndex = grizzly.segments.findIndex((s) => s.kind === "work");
    const withSwitch = buildCues(grizzly, new Set([workIndex]));
    expect(withSwitch.filter((c) => c.kind === "switch")).toEqual([{ atMs: 15_000 + 22_500, kind: "switch" }]);
  });

  it("plays what a frame crosses, and nothing after a long gap", () => {
    expect(cuesBetween(cues, 14_990, 15_010).map((c) => c.kind)).toEqual(["go"]);
    expect(cuesBetween(cues, 15_000, 15_016)).toEqual([]);
    expect(cuesBetween(cues, 10_000, 130_000)).toEqual([]);
    expect(cuesBetween(cues, 15_010, 15_000)).toEqual([]);
  });
});

describe("skipTarget", () => {
  it("goes forward to the next interval and to the end from the last", () => {
    expect(skipTarget(grizzly, 5_000, 1)).toBe(15_000);
    expect(skipTarget(grizzly, grizzly.totalMs - 10, 1)).toBe(grizzly.totalMs);
  });

  it("restarts the interval when well into it, and steps back when just begun", () => {
    expect(skipTarget(grizzly, 40_000, -1)).toBe(15_000);
    expect(skipTarget(grizzly, 16_000, -1)).toBe(0);
    expect(skipTarget(grizzly, 500, -1)).toBe(0);
  });
});
