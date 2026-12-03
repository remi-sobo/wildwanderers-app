import type { CircuitFormat } from "@/lib/circuits/timeline";

// A one-line read of a circuit for a list: "29 min, 3 rounds, 9 moves".
// The length assumes the same number of moves in every round, which is how
// circuits are built; the player works out the exact time from the items.
export function circuitSummaryLine(format: CircuitFormat, moveCount: number, roundCount: number): string {
  const rounds = Math.max(1, Math.floor(roundCount || Number(format.rounds) || 1));
  const sets = Math.max(1, Math.floor(Number(format.sets_per_round) || 1));
  const work = Number(format.work_s) || 0;
  const rest = Number(format.rest_s) || 0;
  const intervals = moveCount * sets;
  const seconds =
    (Number(format.ready_s) || 0) +
    intervals * work +
    Math.max(0, intervals - 1) * rest +
    Math.max(0, rounds - 1) * (Number(format.round_rest_s) || 0);
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} min, ${rounds} ${rounds === 1 ? "round" : "rounds"}, ${moveCount} ${moveCount === 1 ? "move" : "moves"}`;
}
