import Link from "next/link";
import { Play } from "lucide-react";
import { circuitSummaryLine } from "@/lib/circuits/summary";
import type { CircuitSummary } from "@/lib/data/circuits";

// The timed workouts a client can play: the ones their coach has shared and
// any made for them. Renders nothing when there are none.
export function TimedWorkouts({ circuits }: { circuits: CircuitSummary[] }) {
  const playable = circuits.filter((c) => c.moveCount > 0);
  if (playable.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <div>
        <p className="eyebrow text-bark">Timed workouts</p>
        <p className="mt-1 text-[13.5px] text-[color:var(--color-text-muted)]">
          Press play and follow along. The timer and the beeps keep the pace.
        </p>
      </div>
      {playable.map((c) => (
        <Link
          key={c.id}
          href={`/workout/${c.id}`}
          className="flex items-center justify-between gap-4 rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)] transition-colors hover:border-forest"
        >
          <div className="min-w-0">
            <p className="font-[family-name:var(--font-display)] text-[20px] leading-tight text-forest-deep">{c.name}</p>
            <p className="mt-1 text-[13px] text-[color:var(--color-text-muted)]">{circuitSummaryLine(c.format, c.moveCount, c.roundCount)}</p>
          </div>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber text-[#23170c]">
            <Play size={18} aria-hidden="true" />
          </span>
        </Link>
      ))}
    </section>
  );
}
