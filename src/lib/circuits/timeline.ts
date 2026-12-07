// The clock behind the workout player. Pure: given a circuit's format and
// items it lays out every interval on one timeline, and answers "what is
// happening at this many milliseconds in". No timers live here; the player
// feeds it elapsed time measured from performance.now().
//
// The shape matches the approved Grizzly video:
//   get ready, then per round the circuit of moves run sets_per_round times
//   (A B C, A B C, A B C), work then rest, with one longer round rest between
//   rounds (the last short rest folded into it) and no rest after the final
//   work interval.

export type CircuitFormat = {
  rounds: number;
  sets_per_round: number;
  work_s: number;
  rest_s: number;
  round_rest_s: number;
  ready_s: number;
};

export type TimelineItem = { round: number; position: number; movementId: string };

export type SegmentKind = "ready" | "work" | "rest" | "round_rest";

export type Segment = {
  kind: SegmentKind;
  startMs: number;
  durationMs: number;
  // The round and set this interval belongs to. A rest belongs to the work
  // before it; a round rest reports the round just finished.
  round: number;
  set: number;
  // The move on screen: the one being done (work) or the one coming up (ready,
  // rest, round rest). Index into Timeline.moves.
  moveIndex: number;
  // For work: which of the workout's work intervals this is (0-based). For the
  // others: how many work intervals are already done.
  block: number;
};

// One distinct slot in the workout: a move in a round. `number` is the count
// shown beside its name (1 for the first move of round 1, and so on).
export type Move = { round: number; position: number; movementId: string; number: number };

export type CueKind = "tick" | "go" | "stop" | "switch";
export type Cue = { atMs: number; kind: CueKind };

export type Timeline = {
  segments: Segment[];
  moves: Move[];
  totalMs: number;
  workBlocks: number;
  // The block index where each round after the first begins, for the round
  // markers on the progress bar.
  roundStarts: number[];
  rounds: number[];
};

function positive(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : fallback;
}

export function buildTimeline(format: CircuitFormat, items: TimelineItem[]): Timeline {
  const sets = Math.max(1, Math.floor(positive(format.sets_per_round, 1)));
  const workMs = positive(format.work_s, 45) * 1000;
  const restMs = Math.max(0, Number(format.rest_s) || 0) * 1000;
  const roundRestMs = Math.max(0, Number(format.round_rest_s) || 0) * 1000;
  const readyMs = Math.max(0, Number(format.ready_s) || 0) * 1000;

  // The rounds that actually have moves, in order. An empty round is skipped.
  const byRound = new Map<number, TimelineItem[]>();
  for (const it of items) {
    const list = byRound.get(it.round) ?? [];
    list.push(it);
    byRound.set(it.round, list);
  }
  const rounds = [...byRound.keys()].sort((a, b) => a - b);

  const moves: Move[] = [];
  const moveIndexByRound = new Map<number, number[]>();
  for (const r of rounds) {
    const list = byRound.get(r)!.sort((a, b) => a.position - b.position);
    moveIndexByRound.set(
      r,
      list.map((it) => {
        moves.push({ round: r, position: it.position, movementId: it.movementId, number: moves.length + 1 });
        return moves.length - 1;
      }),
    );
  }

  const segments: Segment[] = [];
  const roundStarts: number[] = [];
  let t = 0;
  let block = 0;
  const push = (kind: SegmentKind, durationMs: number, round: number, set: number, moveIndex: number) => {
    if (durationMs <= 0) return;
    segments.push({ kind, startMs: t, durationMs, round, set, moveIndex, block });
    t += durationMs;
  };

  if (moves.length > 0) push("ready", readyMs, rounds[0], 1, 0);

  rounds.forEach((r, ri) => {
    const idx = moveIndexByRound.get(r)!;
    if (ri > 0) roundStarts.push(block);
    for (let s = 1; s <= sets; s++) {
      idx.forEach((moveIndex, mi) => {
        push("work", workMs, r, s, moveIndex);
        block += 1;
        const lastOfRound = s === sets && mi === idx.length - 1;
        if (!lastOfRound) {
          const next = mi === idx.length - 1 ? idx[0] : idx[mi + 1];
          push("rest", restMs, r, s, next);
        } else if (ri < rounds.length - 1) {
          const nextRoundFirst = moveIndexByRound.get(rounds[ri + 1])![0];
          push("round_rest", restMs + roundRestMs, r, s, nextRoundFirst);
        }
      });
    }
  });

  return { segments, moves, totalMs: t, workBlocks: block, roundStarts, rounds };
}

export type ClockState = {
  done: boolean;
  index: number; // the current segment (the last one when done)
  segment: Segment | null;
  intoMs: number; // how far into the segment
  leftMs: number; // left in the segment
  totalLeftMs: number;
  // The whole seconds to show on the countdown: 45 at the start of a 45s
  // interval, 1 during its last second.
  secondsShown: number;
};

export function clockAt(tl: Timeline, elapsedMs: number): ClockState {
  const n = tl.segments.length;
  if (n === 0) {
    return { done: true, index: -1, segment: null, intoMs: 0, leftMs: 0, totalLeftMs: 0, secondsShown: 0 };
  }
  const e = Math.max(0, elapsedMs);
  if (e >= tl.totalMs) {
    const last = tl.segments[n - 1];
    return { done: true, index: n - 1, segment: last, intoMs: last.durationMs, leftMs: 0, totalLeftMs: 0, secondsShown: 0 };
  }
  // Binary search for the segment containing e.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tl.segments[mid].startMs <= e) lo = mid;
    else hi = mid - 1;
  }
  const segment = tl.segments[lo];
  const intoMs = e - segment.startMs;
  const leftMs = segment.durationMs - intoMs;
  return {
    done: false,
    index: lo,
    segment,
    intoMs,
    leftMs,
    totalLeftMs: tl.totalMs - e,
    secondsShown: Math.ceil(leftMs / 1000),
  };
}

// Every sound on the clock, in order. Three ticks lead into each change of
// interval, a high "go" starts each work interval, a low "stop" ends each one.
// `switchAt` lists work intervals (by segment index) whose move is done one
// side then the other: those get a "switch" at the halfway point.
export function buildCues(tl: Timeline, switchSegments: ReadonlySet<number> = new Set()): Cue[] {
  const cues: Cue[] = [];
  tl.segments.forEach((seg, i) => {
    const end = seg.startMs + seg.durationMs;
    if (seg.kind === "work") {
      cues.push({ atMs: seg.startMs, kind: "go" });
      if (switchSegments.has(i)) cues.push({ atMs: seg.startMs + seg.durationMs / 2, kind: "switch" });
    }
    for (const back of [3000, 2000, 1000]) {
      if (seg.durationMs > back) cues.push({ atMs: end - back, kind: "tick" });
    }
    if (seg.kind === "work") cues.push({ atMs: end, kind: "stop" });
  });
  return cues.sort((a, b) => a.atMs - b.atMs);
}

// The cues that fall in (fromMs, toMs]. The player calls this each frame with
// the last and current elapsed time. A long gap (a paused tab, a skip) plays
// nothing: a beep that is late is worse than no beep.
export function cuesBetween(cues: Cue[], fromMs: number, toMs: number, maxGapMs = 750): Cue[] {
  if (toMs <= fromMs || toMs - fromMs > maxGapMs) return [];
  return cues.filter((c) => c.atMs > fromMs && c.atMs <= toMs);
}

// Where "back" and "forward" land: the start of the previous or next interval.
// Back within the first two seconds of an interval goes to the one before;
// later than that, it restarts the current one.
export function skipTarget(tl: Timeline, elapsedMs: number, dir: -1 | 1): number {
  const state = clockAt(tl, elapsedMs);
  if (!state.segment) return 0;
  if (dir === 1) {
    const next = tl.segments[state.index + 1];
    return state.done || !next ? tl.totalMs : next.startMs;
  }
  if (state.done) return tl.segments[tl.segments.length - 1].startMs;
  if (state.intoMs > 2000 || state.index === 0) return state.segment.startMs;
  return tl.segments[state.index - 1].startMs;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// A workout's length in whole minutes, for "29 min".
export function wholeMinutes(ms: number): number {
  return Math.max(1, Math.round(ms / 60000));
}
